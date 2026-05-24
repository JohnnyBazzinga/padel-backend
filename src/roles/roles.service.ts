import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { InviteStatus, Prisma, Role } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { CreateRoleInvitationDto } from './dto';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async createInvitation(adminId: string, inviterName: string, dto: CreateRoleInvitationDto) {
    const email = dto.email.toLowerCase().trim();
    const role = this.normalizeRole(dto.role);
    this.validateInvitableRole(role);

    const existingPending = await this.prisma.roleInvitation.findFirst({
      where: {
        email,
        role,
        status: InviteStatus.PENDING,
      },
    });

    if (existingPending && existingPending.expiresAt > new Date()) {
      throw new ConflictException('There is already a pending invitation for this email and role');
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: true },
    });

    if (user?.roles?.some((r) => r.role === role)) {
      throw new ConflictException('User already has this role');
    }

    const invite = await this.prisma.roleInvitation.create({
      data: {
        email,
        role,
        note: dto.note?.trim() || null,
        status: InviteStatus.PENDING,
        token: randomUUID(),
        expiresAt: this.defaultExpiresAt(),
        invitedById: adminId,
      },
    });

    await this.emailService.sendRoleInviteEmail(
      email,
      inviterName || 'Admin',
      role,
      invite.token,
      dto.note,
    );

    return invite;
  }

  async getPendingInvitations(adminId: string) {
    await this.expireOverdueInvitations({ invitedById: adminId });

    return this.prisma.roleInvitation.findMany({
      where: {
        invitedById: adminId,
        status: InviteStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
      include: { invitedBy: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
  }

  async getInvitationByToken(userEmail: string, token: string) {
    const invitation = await this.findInvitationForLookup({ token, email: userEmail });

    if (invitation.status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    if (invitation.expiresAt <= new Date()) {
      await this.markInviteHandled(invitation.id, InviteStatus.EXPIRED);
      throw new BadRequestException('Invitation has expired');
    }

    return invitation;
  }

  async getMyInvitations(userEmail: string) {
    const email = this.normalizeEmail(userEmail);
    await this.expireOverdueInvitations({ email });

    return this.prisma.roleInvitation.findMany({
      where: {
        email,
        status: InviteStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
      include: { invitedBy: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
  }

  async acceptInvitation(invitationId: string, userId: string, userEmail: string) {
    const invitation = await this.findInvitationForLookup({ id: invitationId, email: userEmail });

    if (invitation.status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    if (invitation.expiresAt <= new Date()) {
      await this.markInviteHandled(invitationId, InviteStatus.EXPIRED);
      throw new BadRequestException('Invitation has expired');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true },
    });

    if (!user || user.isDeleted || !user.isActive) {
      throw new NotFoundException('User not found');
    }

    const alreadyHasRole = user.roles.some((r) => r.role === invitation.role);
    if (alreadyHasRole) {
      await this.markInviteHandled(invitationId, InviteStatus.ACCEPTED);
      return this.prisma.roleInvitation.findUnique({ where: { id: invitationId } });
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.userRole.create({
        data: {
          userId,
          role: invitation.role,
        },
      });

      return tx.roleInvitation.update({
        where: { id: invitationId },
        data: {
          status: InviteStatus.ACCEPTED,
          respondedAt: new Date(),
        },
      });
    });
  }

  async acceptInvitationByToken(token: string, userId: string, userEmail: string) {
    const invitation = await this.findInvitationForLookup({ token, email: userEmail });
    const invitationId = invitation.id;
    return this.acceptInvitation(invitationId, userId, userEmail);
  }

  async rejectInvitation(invitationId: string, userEmail: string) {
    const email = this.normalizeEmail(userEmail);
    return this.handleResponseByEmail(invitationId, email, InviteStatus.REJECTED);
  }

  async rejectInvitationByToken(token: string, userEmail: string) {
    const email = this.normalizeEmail(userEmail);
    const invitation = await this.findInvitationForLookup({ token, email });

    if (invitation.status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    if (invitation.expiresAt <= new Date()) {
      await this.markInviteHandled(invitation.id, InviteStatus.EXPIRED);
      throw new BadRequestException('Invitation has expired');
    }

    return this.markInviteHandled(invitation.id, InviteStatus.REJECTED);
  }

  async cancelInvitation(invitationId: string, inviterId: string) {
    const invitation = await this.prisma.roleInvitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.invitedById !== inviterId) {
      throw new ForbiddenException('You can only cancel invitations that you created');
    }

    if (invitation.status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    return this.markInviteHandled(invitationId, InviteStatus.REJECTED);
  }

  private async handleResponseByEmail(invitationId: string, userEmail: string, status: InviteStatus) {
    const invitation = await this.findInvitationForLookup({ id: invitationId, email: userEmail });

    if (invitation.status !== InviteStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}`);
    }

    if (invitation.expiresAt <= new Date()) {
      await this.prisma.roleInvitation.update({
        where: { id: invitationId },
        data: {
          status: InviteStatus.EXPIRED,
          respondedAt: new Date(),
        },
      });
      throw new BadRequestException('Invitation has expired');
    }

    return this.markInviteHandled(invitationId, status);
  }

  private async markInviteHandled(invitationId: string, status: InviteStatus) {
    return this.prisma.roleInvitation.update({
      where: { id: invitationId },
      data: {
        status,
        respondedAt: new Date(),
      },
    });
  }

  private normalizeEmail(email: string) {
    return email.toLowerCase().trim();
  }

  private async findInvitationForLookup(params: { id?: string; token?: string; email?: string }) {
    if (!params.id && !params.token) {
      throw new BadRequestException('Invitation id or token is required');
    }

    const where: Prisma.RoleInvitationWhereUniqueInput = params.id
      ? { id: params.id }
      : { token: params.token! };

    const invitation = await this.prisma.roleInvitation.findUnique({
      where,
      include: {
        invitedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (params.email && invitation.email !== this.normalizeEmail(params.email)) {
      throw new ForbiddenException('This invitation is not for your account');
    }

    return invitation;
  }

  private normalizeRole(role?: Role) {
    return role || Role.CLUB_OWNER;
  }

  private validateInvitableRole(role: Role) {
    if (role === Role.PLAYER || role === Role.ADMIN) {
      throw new BadRequestException('Cannot invite user to that role');
    }
  }

  private async expireOverdueInvitations(where: { email?: string; invitedById?: string }) {
    await this.prisma.roleInvitation.updateMany({
      where: {
        status: InviteStatus.PENDING,
        expiresAt: { lt: new Date() },
        ...(where.email ? { email: where.email } : {}),
        ...(where.invitedById ? { invitedById: where.invitedById } : {}),
      },
      data: { status: InviteStatus.EXPIRED },
    });
  }

  private defaultExpiresAt() {
    return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  }
}
