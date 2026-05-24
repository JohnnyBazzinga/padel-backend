import { UnauthorizedException } from '@nestjs/common';

import { JwtStrategy } from './jwt.strategy';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { Role } from '@prisma/client';

describe('JwtStrategy', () => {
  const prisma: any = {
    user: {
      findUnique: jest.fn(),
    },
  };

  it('inicializa com JWT_SECRET ausente lança erro', () => {
    const config: any = { get: () => undefined };
    expect(() => new JwtStrategy(config as ConfigService, prisma as PrismaService)).toThrow('JWT_SECRET is required');
  });

  it('devolve roles atualizados da BD na validate', async () => {
    const config: any = { get: () => 'secret' };
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u1',
      isDeleted: false,
      isActive: true,
      roles: [{ role: Role.PLAYER }],
    });

    const strategy = new JwtStrategy(config as ConfigService, prisma as PrismaService);
    const result = await strategy.validate({
      sub: 'u1',
      email: 'user@example.com',
      roles: [Role.PLAYER],
    });

    expect(result).toMatchObject({
      sub: 'u1',
      email: 'user@example.com',
      roles: [Role.PLAYER],
    });
  });

  it('rejeita utilizador inexistente ou inativo', async () => {
    const config: any = { get: () => 'secret' };
    prisma.user.findUnique.mockResolvedValueOnce(null);

    const strategy = new JwtStrategy(config as ConfigService, prisma as PrismaService);
    await expect(
      strategy.validate({ sub: 'u1', email: 'user@example.com', roles: [] }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
