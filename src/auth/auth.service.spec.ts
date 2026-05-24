import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';

import { AuthService } from './auth.service';
import { RegisterDto, LoginDto, RequestResetDto, ResetPasswordDto } from './dto';
import { Role } from '@prisma/client';

describe('AuthService', () => {
  const prisma: any = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    passwordResetToken: {
      deleteMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };

  const jwtService: any = {
    signAsync: jest.fn(),
    verify: jest.fn(),
  };

  const configService: any = {
    get: jest.fn(),
  };

  const emailService: any = {
    sendPasswordResetEmail: jest.fn(),
  };

  const service = new AuthService(
    prisma as any,
    jwtService as unknown as JwtService,
    configService as unknown as ConfigService,
    emailService,
  );

  const tokenPayload = {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    configService.get.mockImplementation((key: string) => {
      if (key === 'JWT_REFRESH_SECRET') {
        return 'refresh-secret';
      }
      if (key === 'JWT_REFRESH_EXPIRES_IN') {
        return 604800;
      }
      return undefined;
    });
  });

  it('regista utilizador com role PLAYER e normaliza o email', async () => {
    const dto: RegisterDto = {
      email: 'John@Example.com',
      password: 'secret123',
      firstName: 'John',
    };

    prisma.user.findUnique.mockResolvedValueOnce(null);
    prisma.user.create.mockResolvedValueOnce({
      id: 'u1',
      email: 'john@example.com',
      roles: [{ role: Role.PLAYER }],
    });
    jwtService.signAsync.mockResolvedValueOnce(tokenPayload.accessToken);
    jwtService.signAsync.mockResolvedValueOnce(tokenPayload.refreshToken);

    jest.spyOn(argon2, 'hash').mockResolvedValueOnce('hashed-pass');

    const result = await service.register(dto);

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'john@example.com',
          roles: {
            create: { role: Role.PLAYER },
          },
        }),
      }),
    );

    expect(result).toMatchObject({
      user: {
        id: 'u1',
        email: 'john@example.com',
        roles: [Role.PLAYER],
      },
      accessToken: tokenPayload.accessToken,
      refreshToken: tokenPayload.refreshToken,
    });
  });

  it('rejeita registo com email já existente', async () => {
    const dto: RegisterDto = {
      email: 'john@example.com',
      password: 'secret123',
    };

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'exists' });

    await expect(service.register(dto)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('faz login com utilizador ativo e password válida', async () => {
    const dto: LoginDto = {
      email: 'JOHN@Example.com',
      password: 'secret123',
    };

    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      email: 'john@example.com',
      passwordHash: 'hash',
      isDeleted: false,
      isActive: true,
      roles: [{ role: Role.PLAYER }],
    });

    jest.spyOn(argon2, 'verify').mockResolvedValueOnce(true);
    jwtService.signAsync.mockResolvedValueOnce(tokenPayload.accessToken);
    jwtService.signAsync.mockResolvedValueOnce(tokenPayload.refreshToken);

    const result = await service.login(dto);

    expect(jwtService.signAsync).toHaveBeenCalledTimes(2);
    expect(result.user.email).toBe('john@example.com');
    expect(result.user.roles).toEqual([Role.PLAYER]);
  });

  it('bloqueia login quando o utilizador está inativo', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      email: 'john@example.com',
      passwordHash: 'hash',
      isDeleted: false,
      isActive: false,
      roles: [{ role: Role.PLAYER }],
    });

    await expect(
      service.login({ email: 'john@example.com', password: 'secret123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('retorna mensagem genérica para pedido de reset de utilizador desconhecido', async () => {
    const dto: RequestResetDto = { email: 'missing@example.com' };

    prisma.user.findUnique.mockResolvedValueOnce(null);

    const response = await service.requestPasswordReset(dto.email);

    expect(response).toEqual({ message: 'If the email exists, a reset link will be sent' });
    expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('gera token de reset e envia email para utilizador ativo', async () => {
    const dto: RequestResetDto = { email: 'john@example.com' };

    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      email: 'john@example.com',
      firstName: 'John',
      isDeleted: false,
      isActive: true,
    });
    prisma.passwordResetToken.deleteMany.mockResolvedValueOnce({ count: 0 });
    prisma.passwordResetToken.create.mockResolvedValueOnce({ id: 't1' });

    const response = await service.requestPasswordReset(dto.email);

    expect(response).toEqual({ message: 'If the email exists, a reset link will be sent' });
    expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      'john@example.com',
      'John',
      expect.any(String),
    );
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'u1' }) }),
    );
  });

  it('rejeita reset com token inválido', async () => {
    const dto: ResetPasswordDto = {
      token: 'bad-token',
      password: 'newPassword123',
    };

    prisma.passwordResetToken.findFirst.mockResolvedValueOnce(null);

    await expect(service.resetPassword(dto)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('permite reset com token válido e marca token como usado', async () => {
    const dto: ResetPasswordDto = {
      token: 'valid-token',
      password: 'newPassword123',
    };

    prisma.passwordResetToken.findFirst.mockResolvedValueOnce({
      id: 'prt1',
      token: 'hash-token',
      userId: 'u1',
      user: { id: 'u1' },
      usedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    prisma.user.update.mockResolvedValueOnce({ id: 'u1' });
    prisma.passwordResetToken.update.mockResolvedValueOnce({ id: 'prt1' });

    jest.spyOn(argon2, 'hash').mockResolvedValueOnce('new-hash');

    const response = await service.resetPassword(dto);

    expect(response).toEqual({ message: 'Password reset successfully' });
    expect(prisma.passwordResetToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prt1' },
        data: { usedAt: expect.any(Date) },
      }),
    );
  });

  it('rejeita alteração de password se password atual estiver errada', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      passwordHash: 'hash',
      isDeleted: false,
      isActive: true,
    });

    jest.spyOn(argon2, 'verify').mockResolvedValueOnce(false);

    await expect(service.changePassword('u1', 'wrong', 'newpass')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('retorna Unauthorized quando o refresh token é inválido', async () => {
    jwtService.verify.mockImplementationOnce(() => {
      throw new Error('invalid');
    });

    await expect(service.refreshToken('invalid-refresh')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('deve rejeitar alteração de password para utilizador inexistente', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);

    await expect(service.changePassword('missing', 'x', 'y')).rejects.toBeInstanceOf(NotFoundException);
  });
});
