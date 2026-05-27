import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateUserDto, SearchUsersDto } from './dto';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        roles: true,
        rankings: {
          where: { category: 'GENERAL', period: 'all-time' },
          take: 1,
        },
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('User not found');
    }

    return this.sanitizeUser(user);
  }

  async getProfile(userId: string) {
    return this.findById(userId);
  }

  async updateProfile(userId: string, dto: UpdateUserDto) {
    const profileData = this._buildProfileUpdateData(dto);
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: profileData,
      include: { roles: true },
    });

    return this.sanitizeUser(user);
  }

  async searchUsers(dto: SearchUsersDto, currentUserId: string) {
    const { query, city, skillLevel, page = 1, limit = 20 } = dto;

    const where: any = {
      isDeleted: false,
      isActive: true,
      id: { not: currentUserId },
    };

    if (query) {
      where.OR = [
        { firstName: { contains: query, mode: 'insensitive' } },
        { lastName: { contains: query, mode: 'insensitive' } },
        { email: { contains: query, mode: 'insensitive' } },
      ];
    }

    if (city) {
      where.city = { contains: city, mode: 'insensitive' };
    }

    if (skillLevel) {
      where.skillLevel = skillLevel;
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          avatarUrl: true,
          city: true,
          skillLevel: true,
          availabilityStatus: true,
          matchesPlayed: true,
          matchesWon: true,
        },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { firstName: 'asc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getPlayerStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        matchesPlayed: true,
        matchesWon: true,
        totalPoints: true,
        rankings: {
          where: { category: 'GENERAL', period: 'all-time' },
          take: 1,
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const winRate = user.matchesPlayed > 0
      ? (user.matchesWon / user.matchesPlayed * 100).toFixed(1)
      : '0.0';

    return {
      matchesPlayed: user.matchesPlayed,
      matchesWon: user.matchesWon,
      winRate: parseFloat(winRate),
      totalPoints: user.totalPoints,
      ranking: user.rankings[0] || null,
    };
  }

  async followUser(currentUserId: string, targetUserId: string) {
    await this._ensureCanFollow(currentUserId, targetUserId);

    const existing = await this.prisma.userFollow.findFirst({
      where: {
        followerId: currentUserId,
        followingId: targetUserId,
      },
    });

    if (!existing) {
      await this.prisma.userFollow.create({
        data: {
          followerId: currentUserId,
          followingId: targetUserId,
        },
      });
    }

    return {
      isFollowingAuthor: true,
      isFollowing: true,
      following: true,
    };
  }

  async unfollowUser(currentUserId: string, targetUserId: string) {
    await this._ensureCanFollow(currentUserId, targetUserId);

    const existing = await this.prisma.userFollow.findFirst({
      where: {
        followerId: currentUserId,
        followingId: targetUserId,
      },
    });

    if (existing) {
      await this.prisma.userFollow.delete({ where: { id: existing.id } });
    }

    return {
      isFollowingAuthor: false,
      isFollowing: false,
      following: false,
    };
  }

  async toggleFollowUser(currentUserId: string, targetUserId: string) {
    await this._ensureCanFollow(currentUserId, targetUserId);

    const existing = await this.prisma.userFollow.findFirst({
      where: {
        followerId: currentUserId,
        followingId: targetUserId,
      },
    });

    if (existing) {
      await this.prisma.userFollow.delete({ where: { id: existing.id } });
      return {
        isFollowingAuthor: false,
        isFollowing: false,
        following: false,
      };
    }

    await this.prisma.userFollow.create({
      data: {
        followerId: currentUserId,
        followingId: targetUserId,
      },
    });

    return {
      isFollowingAuthor: true,
      isFollowing: true,
      following: true,
    };
  }

  private sanitizeUser(user: any) {
    const { passwordHash, ...rest } = user;
    return {
      ...rest,
      roles: user.roles?.map((r: any) => r.role) || [],
    };
  }

  private _buildProfileUpdateData(dto: UpdateUserDto): Record<string, any> {
    const normalized = { ...dto } as Record<string, any>;

    const statusSource =
      normalized.availabilityStatus?.trim() ||
      normalized.status?.trim() ||
      normalized.availability?.trim() ||
      null;

    if (statusSource) {
      normalized.availabilityStatus = this._normalizeAvailabilityStatus(statusSource);
    }

    delete normalized.status;
    delete normalized.availability;

    if (!normalized.availabilityStatus) {
      delete normalized.availabilityStatus;
    }

    return normalized;
  }

  private _normalizeAvailabilityStatus(value: string) {
    const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');

    switch (normalized) {
      case 'a_jogar':
      case 'playing':
      case 'playing_now':
      case 'online':
      case 'activo':
      case 'ativo':
        return 'a_jogar';
      case 'a_procurar_parceiro':
      case 'procurando_parceiro':
      case 'looking':
      case 'need_partner':
      case 'need_1_player':
      case 'need1player':
        return 'a_procurar_parceiro';
      case 'offline':
      case 'ausente':
      case 'away':
        return 'offline';
      case 'ocupado':
      case 'busy':
        return 'busy';
      default:
        return normalized;
    }
  }

  private async _ensureCanFollow(currentUserId: string, targetUserId: string) {
    if (currentUserId === targetUserId) {
      throw new BadRequestException('You cannot follow yourself');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, isDeleted: true },
    });

    if (!target || target.isDeleted) {
      throw new NotFoundException('User not found');
    }
  }
}
