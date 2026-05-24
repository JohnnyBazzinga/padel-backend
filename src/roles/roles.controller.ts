import { Controller, Get, Post, Param, Body } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';

import { CurrentUser, JwtPayload, Roles } from '../common/decorators';
import { RolesService } from './roles.service';
import { CreateRoleInvitationDto } from './dto';

@ApiTags('Roles')
@Controller('roles/invitations')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Post()
  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create role invitation' })
  async createInvitation(@CurrentUser() user: JwtPayload, @Body() dto: CreateRoleInvitationDto) {
    return this.rolesService.createInvitation(
      user.sub,
      user.email,
      dto,
    );
  }

  @Get('pending')
  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Get pending invitations created by current admin' })
  async getPendingInvitations(@CurrentUser() user: JwtPayload) {
    return this.rolesService.getPendingInvitations(user.sub);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get pending invitations for current user email' })
  async getMyInvitations(@CurrentUser() user: JwtPayload) {
    return this.rolesService.getMyInvitations(user.email);
  }

  @Get('token/:token')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get pending invitation by token' })
  async getInvitationByToken(
    @CurrentUser() user: JwtPayload,
    @Param('token') token: string,
  ) {
    return this.rolesService.getInvitationByToken(user.email, token);
  }

  @Post(':id/accept')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Accept role invitation' })
  async acceptInvitation(
    @CurrentUser() user: JwtPayload,
    @Param('id') invitationId: string,
  ) {
    return this.rolesService.acceptInvitation(invitationId, user.sub, user.email);
  }

  @Post('token/:token/accept')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Accept role invitation by token' })
  async acceptInvitationByToken(
    @CurrentUser() user: JwtPayload,
    @Param('token') token: string,
  ) {
    return this.rolesService.acceptInvitationByToken(token, user.sub, user.email);
  }

  @Post(':id/reject')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reject role invitation' })
  async rejectInvitation(
    @CurrentUser() user: JwtPayload,
    @Param('id') invitationId: string,
  ) {
    return this.rolesService.rejectInvitation(invitationId, user.email);
  }

  @Post('token/:token/reject')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reject role invitation by token' })
  async rejectInvitationByToken(
    @CurrentUser() user: JwtPayload,
    @Param('token') token: string,
  ) {
    return this.rolesService.rejectInvitationByToken(token, user.email);
  }

  @Post(':id/cancel')
  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Cancel pending invitation created by current admin' })
  async cancelInvitation(
    @CurrentUser() user: JwtPayload,
    @Param('id') invitationId: string,
  ) {
    return this.rolesService.cancelInvitation(invitationId, user.sub);
  }
}
