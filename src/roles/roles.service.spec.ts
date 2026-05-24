import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InviteStatus, Role } from '@prisma/client';

import { RolesService } from './roles.service';
import { EmailService } from '../email/email.service';

describe('RolesService', () => {
  const prisma: any = {
    roleInvitation: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    userRole: {
      create: jest.fn(),
    },
    $transaction: jest.fn(async (callback: (tx: any) => Promise<any>) => callback(prisma)),
  };

  const emailService: EmailService = {
    sendRoleInviteEmail: jest.fn(),
  } as unknown as EmailService;

  const service = new RolesService(prisma, emailService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('cria convite e envia email', async () => {
    prisma.roleInvitation.findFirst.mockResolvedValueOnce(null);
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'user-1', roles: [] });
    prisma.roleInvitation.create.mockResolvedValueOnce({
      id: 'inv-1',
      email: 'organizer@exemplo.pt',
      role: Role.CLUB_OWNER,
    });

    const result = await service.createInvitation('admin-1', 'Admin', {
      email: 'organizer@exemplo.pt',
      role: Role.CLUB_OWNER,
      note: 'Criar torneios',
    });

    expect(result.id).toBe('inv-1');
    expect(prisma.roleInvitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'organizer@exemplo.pt',
          role: Role.CLUB_OWNER,
          note: 'Criar torneios',
          invitedById: 'admin-1',
        }),
      }),
    );
    expect(emailService.sendRoleInviteEmail).toHaveBeenCalledWith(
      'organizer@exemplo.pt',
      'Admin',
      Role.CLUB_OWNER,
      expect.any(String),
      'Criar torneios',
    );
  });

  it('rejeita convite duplicado pendente', async () => {
    prisma.roleInvitation.findFirst.mockResolvedValueOnce({
      status: InviteStatus.PENDING,
      email: 'organizer@exemplo.pt',
      role: Role.CLUB_OWNER,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await expect(
      service.createInvitation('admin-1', 'Admin', {
        email: 'organizer@exemplo.pt',
        role: Role.CLUB_OWNER,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('aceita convite por token e atribui role', async () => {
    const invitation = {
      id: 'inv-1',
      email: 'organizer@exemplo.pt',
      role: Role.CLUB_OWNER,
      status: InviteStatus.PENDING,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      invitedBy: { id: 'admin-1', email: 'admin@exemplo.pt', firstName: 'Admin', lastName: 'User' },
    };

    prisma.roleInvitation.findUnique
      .mockResolvedValueOnce(invitation)
      .mockResolvedValueOnce(invitation);
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      roles: [],
      isDeleted: false,
      isActive: true,
    });

    prisma.roleInvitation.update.mockResolvedValueOnce({
      ...invitation,
      status: InviteStatus.ACCEPTED,
    });

    await service.acceptInvitationByToken('token-1', 'user-1', 'organizer@exemplo.pt');

    expect(prisma.userRole.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        role: Role.CLUB_OWNER,
      },
    });
    expect(prisma.roleInvitation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1' },
        data: { status: InviteStatus.ACCEPTED, respondedAt: expect.any(Date) },
      }),
    );
  });

  it('recusa convite por token', async () => {
    prisma.roleInvitation.findUnique
      .mockResolvedValueOnce({
        id: 'inv-1',
        email: 'organizer@exemplo.pt',
        role: Role.CLUB_OWNER,
        status: InviteStatus.PENDING,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        invitedBy: { id: 'admin-1', email: 'admin@exemplo.pt', firstName: 'Admin', lastName: '' },
      });
    prisma.roleInvitation.update.mockResolvedValueOnce({
      status: InviteStatus.REJECTED,
    });

    await service.rejectInvitationByToken('token-1', 'organizer@exemplo.pt');

    expect(prisma.roleInvitation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1' },
        data: { status: InviteStatus.REJECTED, respondedAt: expect.any(Date) },
      }),
    );
  });

  it('rejeita convite expirado', async () => {
    const invitation = {
      id: 'inv-1',
      email: 'organizer@exemplo.pt',
      role: Role.CLUB_OWNER,
      status: InviteStatus.PENDING,
      expiresAt: new Date(Date.now() - 1000),
      invitedBy: { id: 'admin-1', email: 'admin@exemplo.pt', firstName: 'Admin', lastName: 'User' },
    };

    prisma.roleInvitation.findUnique.mockResolvedValueOnce(invitation);
    prisma.roleInvitation.update.mockResolvedValueOnce({ ...invitation, status: InviteStatus.EXPIRED });

    await expect(
      service.acceptInvitationByToken('token-1', 'user-1', 'organizer@exemplo.pt'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.roleInvitation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1' },
        data: { status: InviteStatus.EXPIRED, respondedAt: expect.any(Date) },
      }),
    );
  });
});
