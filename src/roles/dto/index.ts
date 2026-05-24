import { IsEmail, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';

export class CreateRoleInvitationDto {
  @ApiProperty({
    example: 'organizer@example.com',
    description: 'Email do utilizador a convidar',
  })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    enum: Role,
    example: 'CLUB_OWNER',
    description: 'Role a conceder. Atualmente suporta CLUB_OWNER e ADMIN',
  })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @ApiPropertyOptional({
    example: 'Convidar para gerir eventos e torneios',
    description: 'Nota opcional enviada no convite',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
