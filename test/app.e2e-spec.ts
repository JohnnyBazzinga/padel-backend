import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';

import { AppModule } from '../src/app.module';
import { EmailService } from '../src/email/email.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { MatchStatus, SkillLevel, Role, InviteStatus } from '@prisma/client';

interface TestUser {
  id: string;
  email: string;
  firstName: string;
  lastName?: string;
  city?: string;
  skillLevel: SkillLevel;
  isActive: boolean;
  isDeleted: boolean;
  roles: Array<{ role: Role }>;
}

interface TestMatch {
  id: string;
  title?: string;
  description?: string;
  courtId: string | null;
  bookingId: string | null;
  date: Date;
  startTime: string;
  endTime: string;
  minLevel: SkillLevel;
  maxLevel: SkillLevel;
  status: MatchStatus;
  playersNeeded: number;
  isPrivate: boolean;
  location: string | null;
  city: string | null;
  players: Array<{
    id: string;
    matchId: string;
    userId: string;
    team: number;
    position?: string | null;
    isOrganizer: boolean;
    confirmedAt: Date | null;
  }>;
}

interface TestMatchInvite {
  id: string;
  matchId: string;
  email: string;
  token: string;
  status: InviteStatus;
  respondedAt: Date | null;
  createdAt: Date;
  expiresAt: Date;
}

function createInMemoryPrisma() {
  const users = new Map<string, TestUser>();
  const matches = new Map<string, TestMatch>();
  const invites = new Map<string, TestMatchInvite>();
  const matchPlayers = new Map<string, TestMatch['players'][number]>();
  const notifications: any[] = [];
  let playerSequence = 1;

  const findUserById = async (id: string) => users.get(id) || null;
  const findUserByEmail = async (email: string) => {
    const normalized = email.toLowerCase();
    for (const user of users.values()) {
      if (user.email.toLowerCase() === normalized) {
        return user;
      }
    }
    return null;
  };

  const buildMatchUsers = (match: TestMatch) =>
    match.players.map((player) => {
      const user = users.get(player.userId) || { id: player.userId, email: '', firstName: 'Unknown' };
      return {
        ...player,
        user,
      };
    });

  const buildMatch = (match: TestMatch, include?: { players?: any }) => {
    const rawMatch: any = {
      ...match,
      date: match.date.toISOString(),
    };

    if (include?.players?.include) {
      rawMatch.players = buildMatchUsers(match);
    } else {
      rawMatch.players = [...match.players];
    }

    return rawMatch;
  };

  return {
    seed: {
      reset() {
        users.clear();
        matches.clear();
        invites.clear();
        matchPlayers.clear();
        notifications.length = 0;
      },
      upsertUser(user: TestUser) {
        users.set(user.id, user);
      },
      users,
      matches,
      invites,
    },
    get prisma() {
      return {
        user: {
          findUnique: jest.fn(async ({ where }: any) => {
            const user = where.id ? await findUserById(where.id) : await findUserByEmail(where.email);
            if (!user) {
              return null;
            }
            return {
              ...user,
              roles: user.roles || [],
            };
          }),
          findMany: jest.fn(async () => []),
          create: jest.fn(async ({ data }: any) => {
            const user = {
              id: data.id || uuidv4(),
              email: data.email,
              firstName: data.firstName || 'Unknown',
              isActive: data.isActive ?? true,
              isDeleted: data.isDeleted ?? false,
              skillLevel: data.skillLevel || SkillLevel.BEGINNER,
              roles: data.roles?.create ? [{ role: data.roles.create.role }] : [{ role: Role.PLAYER }],
            } as TestUser;
            users.set(user.id, user);
            return user;
          }),
          update: jest.fn(async ({ where, data }: any) => {
            const user = await findUserById(where.id);
            if (!user) {
              return null;
            }
            if (data.isActive !== undefined) user.isActive = data.isActive;
            if (data.isDeleted !== undefined) user.isDeleted = data.isDeleted;
            return user;
          }),
          count: jest.fn(async () => users.size),
        },
        match: {
          create: jest.fn(async ({ data, include }: any) => {
            const playerId = `mp-${playerSequence++}`;
            const organizerId = data.players.create.userId;
            const match: TestMatch = {
              id: uuidv4(),
              title: data.title,
              description: data.description,
              courtId: data.courtId || null,
              bookingId: data.bookingId || null,
              date: data.date instanceof Date ? data.date : new Date(data.date),
              startTime: data.startTime,
              endTime: data.endTime,
              minLevel: data.minLevel,
              maxLevel: data.maxLevel,
              status: data.status,
              playersNeeded: data.playersNeeded,
              isPrivate: data.isPrivate,
              location: data.location || null,
              city: data.city || null,
              players: [
                {
                  id: playerId,
                  matchId: '',
                  userId: organizerId,
                  team: 1,
                  position: null,
                  isOrganizer: true,
                  confirmedAt: new Date(),
                },
              ],
            };
            match.players[0].matchId = match.id;
            matchPlayers.set(playerId, match.players[0]);
            matches.set(match.id, match);
            return include ? buildMatch(match, include) : match;
          }),
          findUnique: jest.fn(async ({ where, include }: any) => {
            const match = matches.get(where.id);
            if (!match) return null;

            const response: any = buildMatch(match, include);

            if (include?.players?.include?.user) {
              response.players = buildMatchUsers(match);
            }

            if (include?.court?.include?.club || include?.court) {
              response.court = {
                id: match.courtId || 'court-1',
                club: {
                  id: 'club-1',
                  name: 'Club Mock',
                  city: match.city || 'Lisboa',
                },
              };
            }

            if (include?.booking) {
              response.booking = null;
            }

            if (include?.invites) {
              response.invites = [...invites.values()].filter((invite) => invite.matchId === match.id);
            }

            return response;
          }),
          findMany: jest.fn(async ({ skip = 0, take = 20 }: any) => {
            return Array.from(matches.values())
              .slice(skip, skip + take)
              .map((match) => buildMatch(match, {}));
          }),
          count: jest.fn(async () => matches.size),
          update: jest.fn(async ({ where, data, include }: any) => {
            const match = matches.get(where.id);
            if (!match) {
              return null;
            }

            Object.assign(match, data);
            if (data.status === MatchStatus.FULL) {
              match.status = MatchStatus.FULL;
            }
            if (data.status === MatchStatus.CANCELLED) {
              match.status = MatchStatus.CANCELLED;
            }

            const response: any = buildMatch(match, include);
            if (include?.players?.include?.user) {
              response.players = buildMatchUsers(match);
            }

            return response;
          }),
        },
        matchInvite: {
          findFirst: jest.fn(async ({ where }: any) => {
            const list = Array.from(invites.values());
            return (
              list.find((invite) => {
                if (where.matchId && invite.matchId !== where.matchId) return false;
                if (where.email && invite.email !== where.email) return false;
                if (where.status && invite.status !== where.status) return false;
                return true;
              }) || null
            );
          }),
          findUnique: jest.fn(async ({ where, include }: any) => {
            const invite = Array.from(invites.values()).find((item) => item.token === where.token) || null;
            if (!invite) {
              return null;
            }

            const match = matches.get(invite.matchId);
            if (!match) return null;

            return {
              ...invite,
              match: buildMatch(match, include?.match),
            };
          }),
          create: jest.fn(async ({ data }: any) => {
            const token = data.token || uuidv4();
            const invite: TestMatchInvite = {
              id: uuidv4(),
              matchId: data.matchId,
              email: data.email.toLowerCase(),
              token,
              status: InviteStatus.PENDING,
              respondedAt: null,
              createdAt: new Date(),
              expiresAt: data.expiresAt,
            };
            invites.set(token, invite);
            return invite;
          },
          ),
          update: jest.fn(async ({ where, data }: any) => {
            const invite = Array.from(invites.values()).find((item) => item.id === where.id);
            if (!invite) {
              return null;
            }
            Object.assign(invite, data);
            return invite;
          }),
        },
        matchPlayer: {
          create: jest.fn(async ({ data }: any) => {
            const match = matches.get(data.matchId);
            if (!match) {
              return null;
            }

            const existing = match.players.some((player) => player.userId === data.userId);
            if (existing) {
              throw new Error('Duplicate player');
            }

            const player = {
              id: `mp-${playerSequence++}`,
              matchId: data.matchId,
              userId: data.userId,
              team: data.team || 0,
              position: data.position,
              isOrganizer: false,
              confirmedAt: new Date(),
            };
            match.players.push(player);
            matchPlayers.set(player.id, player);
            return player;
          }),
          delete: jest.fn(async ({ where }: any) => {
            for (const [id, player] of matchPlayers.entries()) {
              if (id === where.id) {
                const match = matches.get(player.matchId);
                if (match) {
                  match.players = match.players.filter((current) => current.id !== id);
                }
                matchPlayers.delete(id);
                break;
              }
            }
            return {};
          }),
        },
        conversation: {
          findMany: jest.fn(async () => []),
        },
        chatMessage: {
          count: jest.fn(async () => 0),
          findMany: jest.fn(async () => []),
          updateMany: jest.fn(async () => ({ count: 0 })),
          create: jest.fn(async () => ({})),
        },
        court: {
          findUnique: jest.fn(async () => null),
        },
        booking: {},
        notification: {
          create: jest.fn(async (data: any) => {
            const item = {
              id: uuidv4(),
              ...data.data,
              isRead: false,
              createdAt: new Date(),
            };
            notifications.push(item);
            return item;
          }),
          findMany: jest.fn(async ({ skip = 0, take = 20 }: any) => notifications.slice(skip, skip + take)),
          count: jest.fn(async () => notifications.length),
          updateMany: jest.fn(async () => ({ count: 0 })),
        },
        club: {},
        ranking: {},
        tournament: {},
        passwordResetToken: {},
        userRole: {},
      };
    },
  };
}

describe('Padel API e2e (matches + roles)', () => {
  const API_PREFIX = '/api';
  let app: INestApplication;
  let module: TestingModule;
  let jwtService: JwtService;
  let server: any;
  let prismaSeed: ReturnType<typeof createInMemoryPrisma>;

  const owner = {
    id: 'user-owner',
    email: 'organizador@padel.test',
    firstName: 'Organizador',
    lastName: 'Teste',
    city: 'Lisboa',
    skillLevel: SkillLevel.INTERMEDIATE,
    isActive: true,
    isDeleted: false,
    roles: [{ role: Role.PLAYER }],
  };

  const invited = {
    id: 'user-invited',
    email: 'convidado@padel.test',
    firstName: 'Convidado',
    lastName: 'Teste',
    city: 'Lisboa',
    skillLevel: SkillLevel.INTERMEDIATE,
    isActive: true,
    isDeleted: false,
    roles: [{ role: Role.PLAYER }],
  };

  const plainUser = {
    id: 'user-plain',
    email: 'normal@padel.test',
    firstName: 'Normal',
    lastName: 'Teste',
    city: 'Porto',
    skillLevel: SkillLevel.INTERMEDIATE,
    isActive: true,
    isDeleted: false,
    roles: [{ role: Role.PLAYER }],
  };

  const ownerToken = () => {
    const token = jwtService.sign({
      sub: owner.id,
      email: owner.email,
      roles: [Role.PLAYER],
    });
    return `Bearer ${token}`;
  };

  const invitedToken = () => {
    const token = jwtService.sign({
      sub: invited.id,
      email: invited.email,
      roles: [Role.PLAYER],
    });
    return `Bearer ${token}`;
  };

  const plainToken = () => {
    const token = jwtService.sign({
      sub: plainUser.id,
      email: plainUser.email,
      roles: [Role.PLAYER],
    });
    return `Bearer ${token}`;
  };


  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'e2e-jwt-secret';
    process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret';
    process.env.JWT_EXPIRES_IN = '900';
    process.env.JWT_REFRESH_EXPIRES_IN = '604800';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/padel_e2e';
    process.env.RATE_LIMIT_TTL = '60000';
    process.env.RATE_LIMIT_MAX = '100';
    process.env.API_PREFIX = 'api';

    prismaSeed = createInMemoryPrisma();
    module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaSeed.prisma)
      .overrideProvider(EmailService)
      .useValue({
        sendMatchInviteEmail: jest.fn(),
        sendPasswordResetEmail: jest.fn(),
        sendBookingConfirmationEmail: jest.fn(),
      })
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: {
          enableImplicitConversion: true,
        },
      }),
    );
    await app.init();

    jwtService = module.get(JwtService);
    server = app.getHttpServer();
  });

  beforeEach(() => {
    prismaSeed.seed.reset();
    prismaSeed.seed.upsertUser(owner);
    prismaSeed.seed.upsertUser(invited);
    prismaSeed.seed.upsertUser(plainUser);
    prismaSeed.seed.upsertUser({
      id: 'user-admin',
      email: 'admin@padel.test',
      firstName: 'Admin',
      lastName: 'Sistema',
      city: 'Lisboa',
      skillLevel: SkillLevel.PROFESSIONAL,
      isActive: true,
      isDeleted: false,
      roles: [{ role: Role.ADMIN }],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('nega acesso a rotas de match protegidas sem token', async () => {
    await request(server)
      .post(`${API_PREFIX}/matches`)
      .send({
        date: '2026-06-15',
        startTime: '10:00',
        endTime: '11:30',
      })
      .expect(401);
  });

  it('percorre ciclo completo de convite: cria match privado, convida e aceita', async () => {
    const createResponse = await request(server)
      .post(`${API_PREFIX}/matches`)
      .set('Authorization', ownerToken())
      .send({
        date: '2026-06-15',
        startTime: '10:00',
        endTime: '11:30',
        isPrivate: true,
        city: 'Lisboa',
        minLevel: SkillLevel.INTERMEDIATE,
        maxLevel: SkillLevel.INTERMEDIATE,
      })
      .expect(201);

    expect(createResponse.body.isPrivate).toBe(true);
    expect(Array.isArray(createResponse.body.players)).toBe(true);
    const matchId = createResponse.body.id;

    const inviteResponse = await request(server)
      .post(`${API_PREFIX}/matches/${matchId}/invite`)
      .set('Authorization', ownerToken())
      .send({ email: invited.email.toUpperCase() })
      .expect(201);

    const inviteToken = inviteResponse.body.token;
    expect(typeof inviteToken).toBe('string');

    await request(server)
      .post(`${API_PREFIX}/matches/invites/${inviteToken}/accept`)
      .set('Authorization', plainToken())
      .expect(403);

    await request(server)
      .post(`${API_PREFIX}/matches/${matchId}/join`)
      .set('Authorization', invitedToken())
      .send({})
      .expect(403);

    const acceptResponse = await request(server)
      .post(`${API_PREFIX}/matches/invites/${inviteToken}/accept`)
      .set('Authorization', invitedToken())
      .expect(201);

    const updatedMatch = acceptResponse.body;
    expect(updatedMatch.players).toHaveLength(2);
    const invitedPlayer = updatedMatch.players.find((player: any) => player.user?.email === invited.email);
    expect(invitedPlayer).toBeDefined();

    await request(server)
      .post(`${API_PREFIX}/matches/invites/${inviteToken}/accept`)
      .set('Authorization', invitedToken())
      .expect(400);
  });

  it('bloqueia acoes de match fora do organizador', async () => {
    const createResponse = await request(server)
      .post(`${API_PREFIX}/matches`)
      .set('Authorization', ownerToken())
      .send({
        date: '2026-06-16',
        startTime: '18:00',
        endTime: '19:30',
        isPrivate: false,
        city: 'Braga',
      })
      .expect(201);

    const matchId = createResponse.body.id;

    await request(server)
      .patch(`${API_PREFIX}/matches/${matchId}/score`)
      .set('Authorization', plainToken())
      .send({ score: '6-4 6-2' })
      .expect(403);

    const scoreResponse = await request(server)
      .patch(`${API_PREFIX}/matches/${matchId}/score`)
      .set('Authorization', ownerToken())
      .send({ score: '6-4 6-2' })
      .expect(200);

    expect(scoreResponse.body.status).toBe(MatchStatus.COMPLETED);
  });

  it('bloqueia convite por utilizador nao organizador e valida roles em endpoint protegido', async () => {
    const createResponse = await request(server)
      .post(`${API_PREFIX}/matches`)
      .set('Authorization', ownerToken())
      .send({
        date: '2026-06-17',
        startTime: '09:00',
        endTime: '10:30',
        isPrivate: true,
        city: 'Porto',
      })
      .expect(201);

    const matchId = createResponse.body.id;

    await request(server)
      .post(`${API_PREFIX}/matches/${matchId}/invite`)
      .set('Authorization', plainToken())
      .send({ email: invited.email })
      .expect(403);

    await request(server)
      .post(`${API_PREFIX}/clubs`)
      .set('Authorization', plainToken())
      .send({
        name: 'Clube Fake',
        slug: 'clube-fake',
        address: 'Rua X',
        city: 'Lisboa',
      })
      .expect(403);
  });
});
