import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InviteStatus, MatchStatus, SkillLevel } from '@prisma/client';

import { MatchesService } from './matches.service';
import { JoinMatchDto, InviteToMatchDto } from './dto';
import { EmailService } from '../email/email.service';

describe('MatchesService', () => {
  const prisma: any = {
    match: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    matchInvite: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    matchPlayer: {
      create: jest.fn(),
      delete: jest.fn(),
    },
    conversation: {
      findMany: jest.fn(),
    },
  };

  const emailService: EmailService = {
    sendMatchInviteEmail: jest.fn(),
  } as unknown as EmailService;

  const service = new MatchesService(prisma, emailService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejeita join privado sem convite aceite', async () => {
    const match = {
      id: 'm1',
      isPrivate: true,
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      playersNeeded: 4,
      players: [{ userId: 'owner', isOrganizer: true }],
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValueOnce(match);
    prisma.user.findUnique.mockResolvedValueOnce({ email: 'player@example.com', isDeleted: false, isActive: true });
    prisma.matchInvite.findFirst.mockResolvedValueOnce(null);

    await expect(service.join('m1', {} as JoinMatchDto, 'u2')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('bloqueia convite por utilizador não organizador', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      players: [{ userId: 'owner', isOrganizer: true }],
      playersNeeded: 4,
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValue(match);

    await expect(
      service.invitePlayer('m1', { email: 'friend@example.com' } as InviteToMatchDto, 'other-user'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('bloqueia convite quando match já não está aberto', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.FULL,
      players: [{ userId: 'owner', isOrganizer: true }],
      playersNeeded: 4,
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValue(match);

    await expect(
      service.invitePlayer('m1', { email: 'friend@example.com' } as InviteToMatchDto, 'owner'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita convidar utilizador já no match', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      players: [
        { userId: 'owner', isOrganizer: true },
        { userId: 'friend-id', isOrganizer: false },
      ],
      playersNeeded: 4,
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValue(match);
    prisma.user.findUnique.mockResolvedValue({ id: 'friend-id', email: 'friend@example.com' });

    await expect(
      service.invitePlayer('m1', { email: 'friend@example.com' } as InviteToMatchDto, 'owner'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita convidar email com convite pendente', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      players: [{ userId: 'owner', isOrganizer: true }],
      playersNeeded: 4,
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: { club: { name: 'Club' } },
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValue(match);
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'friend-id', email: 'friend@example.com' });
    prisma.matchInvite.findFirst.mockResolvedValueOnce({ id: 'inv1' });

    await expect(
      service.invitePlayer('m1', { email: 'friend@example.com' } as InviteToMatchDto, 'owner'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cria convite e envia email quando os dados são válidos', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      players: [
        {
          userId: 'owner',
          isOrganizer: true,
          user: { firstName: 'Owner', id: 'owner' },
        },
      ],
      playersNeeded: 4,
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: { club: { name: 'Club' } },
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValue(match);
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'friend-id', email: 'friend@example.com' });
    prisma.matchInvite.findFirst.mockResolvedValueOnce(null);
    prisma.matchInvite.create.mockResolvedValueOnce({ id: 'invite-1' });
    prisma.user.findUnique.mockResolvedValueOnce({ id: 'owner', firstName: 'Owner' });

    const result = await service.invitePlayer(
      'm1',
      { email: 'friend@example.com' } as InviteToMatchDto,
      'owner',
    );

    expect(prisma.matchInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          matchId: 'm1',
          email: 'friend@example.com',
        }),
      }),
    );
    expect(emailService.sendMatchInviteEmail).toHaveBeenCalledWith(
      'friend@example.com',
      'Owner',
      expect.objectContaining({
        location: 'Club',
        date: match.date.toLocaleDateString('pt-PT'),
        time: '10:00',
      }),
      undefined,
    );
    expect(result).toEqual({ id: 'invite-1' });
  });

  it('rejeita aceitar convite com email não correspondente', async () => {
    prisma.matchInvite.findUnique.mockResolvedValueOnce({
      id: 'inv1',
      matchId: 'm1',
      status: InviteStatus.PENDING,
      email: 'other@example.com',
      match: {
        id: 'm1',
        status: MatchStatus.LOOKING_FOR_PLAYERS,
        players: [],
        playersNeeded: 4,
        minLevel: SkillLevel.BEGINNER,
        maxLevel: SkillLevel.PROFESSIONAL,
      },
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await expect(service.getInviteByToken('token', 'player@example.com')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('marca convite expirado e rejeita', async () => {
    const invite = {
      id: 'inv1',
      matchId: 'm1',
      status: InviteStatus.PENDING,
      email: 'player@example.com',
      expiresAt: new Date(Date.now() - 1000),
      match: { id: 'm1', status: MatchStatus.LOOKING_FOR_PLAYERS },
    };

    prisma.matchInvite.findUnique.mockResolvedValueOnce(invite);
    prisma.matchInvite.update.mockResolvedValueOnce({ ...invite, status: InviteStatus.EXPIRED });

    await expect(service.getInviteByToken('token', 'player@example.com')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.matchInvite.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'inv1' }, data: { status: InviteStatus.EXPIRED } }),
    );
  });

  it('aceita convite válido e adiciona jogador', async () => {
    const invite = {
      id: 'inv1',
      matchId: 'm1',
      status: InviteStatus.PENDING,
      email: 'player@example.com',
      match: {
        id: 'm1',
        status: MatchStatus.LOOKING_FOR_PLAYERS,
        players: [{ userId: 'owner', isOrganizer: true }],
        playersNeeded: 4,
        minLevel: SkillLevel.BEGINNER,
        maxLevel: SkillLevel.PROFESSIONAL,
        date: new Date(),
      },
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    };

    prisma.matchInvite.findUnique.mockResolvedValueOnce(invite);
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'player',
      isDeleted: false,
      isActive: true,
      skillLevel: SkillLevel.INTERMEDIATE,
    });
    prisma.matchPlayer.create.mockResolvedValueOnce({ id: 'p1' });
    prisma.match.findUnique
      .mockResolvedValueOnce(invite.match)
      .mockResolvedValueOnce({ ...invite.match, players: [...invite.match.players, { userId: 'player' }] });
    prisma.matchInvite.update.mockResolvedValueOnce({ id: 'inv1', status: InviteStatus.ACCEPTED });

    await expect(service.acceptInvite('token', 'player', 'player@example.com')).resolves.toBeDefined();

    expect(prisma.matchPlayer.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ matchId: 'm1', userId: 'player' }) }),
    );
  });

  it('rejeita entrada com skill level fora do intervalo', async () => {
    const match = {
      id: 'm1',
      isPrivate: false,
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      playersNeeded: 4,
      players: [{ userId: 'owner', isOrganizer: true }],
      minLevel: SkillLevel.ADVANCED,
      maxLevel: SkillLevel.ADVANCED,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    };

    prisma.match.findUnique.mockResolvedValueOnce(match);
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u2',
      email: 'player@example.com',
      isDeleted: false,
      isActive: true,
      skillLevel: SkillLevel.BEGINNER,
    });
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'u2',
      isDeleted: false,
      isActive: true,
      skillLevel: SkillLevel.BEGINNER,
    });

    await expect(service.join('m1', {} as JoinMatchDto, 'u2')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloqueia join de utilizador inativo', async () => {
    prisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      isPrivate: false,
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      playersNeeded: 4,
      players: [{ userId: 'owner', isOrganizer: true }],
      minLevel: SkillLevel.BEGINNER,
      maxLevel: SkillLevel.PROFESSIONAL,
      date: new Date(),
      startTime: '10:00',
      endTime: '11:00',
      court: null,
      location: 'Lisboa',
      city: 'Lisboa',
    });
    prisma.user.findUnique.mockResolvedValueOnce({ email: 'player@example.com', isDeleted: false, isActive: false });

    await expect(service.join('m1', {} as JoinMatchDto, 'u2')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita getInvite se não encontrado', async () => {
    prisma.matchInvite.findUnique.mockResolvedValueOnce(null);
    await expect(service.getInviteByToken('bad-token', 'player@example.com')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejeita aceitar convite quando utilizador está inativo', async () => {
    const invite = {
      id: 'inv1',
      matchId: 'm1',
      status: InviteStatus.PENDING,
      email: 'player@example.com',
      match: {
        id: 'm1',
        status: MatchStatus.LOOKING_FOR_PLAYERS,
        players: [{ userId: 'owner', isOrganizer: true }],
        playersNeeded: 4,
        minLevel: SkillLevel.BEGINNER,
        maxLevel: SkillLevel.PROFESSIONAL,
        date: new Date(),
      },
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    };

    prisma.matchInvite.findUnique.mockResolvedValueOnce(invite);
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'player',
      email: 'player@example.com',
      isDeleted: false,
      isActive: false,
      skillLevel: SkillLevel.BEGINNER,
    });

    await expect(service.acceptInvite('token', 'player', 'player@example.com')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('filtra matches por intervalo de skill sem erro de tipos Prisma', async () => {
    const match = {
      id: 'm1',
      status: MatchStatus.LOOKING_FOR_PLAYERS,
      date: new Date('2026-05-25'),
      startTime: '10:00',
      endTime: '11:00',
      city: 'Lisboa',
      minLevel: SkillLevel.ADVANCED,
      maxLevel: SkillLevel.PROFESSIONAL,
      players: [],
      court: null,
      playersNeeded: 4,
      isPrivate: false,
    };

    prisma.match.findMany.mockResolvedValueOnce([match]);
    prisma.match.count.mockResolvedValueOnce(1);

    const result = await service.findAll({
      city: 'Lisboa',
      minLevel: SkillLevel.INTERMEDIATE,
      maxLevel: SkillLevel.PROFESSIONAL,
    } as any);

    expect(prisma.match.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          minLevel: { in: [SkillLevel.INTERMEDIATE, SkillLevel.ADVANCED, SkillLevel.PROFESSIONAL] },
          maxLevel: {
            in: [
              SkillLevel.BEGINNER,
              SkillLevel.INTERMEDIATE,
              SkillLevel.ADVANCED,
              SkillLevel.PROFESSIONAL,
            ],
          },
        }),
      }),
    );
    expect(result.data).toHaveLength(1);
  });

  it('rejeita intervalo de skill inválido', async () => {
    await expect(
      service.findAll({
        city: 'Lisboa',
        minLevel: SkillLevel.PROFESSIONAL,
        maxLevel: SkillLevel.BEGINNER,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
