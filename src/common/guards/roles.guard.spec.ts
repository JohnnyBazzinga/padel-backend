import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';

import { RolesGuard } from './roles.guard';
import { Role } from '@prisma/client';

describe('RolesGuard', () => {
  const reflector: any = {
    getAllAndOverride: jest.fn(),
  };

  const createContext = (user?: any) => ({
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => ({}),
    getClass: () => ({}),
  }) as any;

  const guard = new RolesGuard(reflector as unknown as Reflector);

  it('permite quando não há roles requeridas', () => {
    reflector.getAllAndOverride.mockReturnValueOnce(null);
    expect(guard.canActivate(createContext({ roles: [Role.PLAYER] }))).toBe(true);
  });

  it('bloqueia quando request sem utilizador para rota protegida', () => {
    reflector.getAllAndOverride.mockReturnValueOnce([Role.ADMIN]);
    expect(guard.canActivate(createContext(undefined))).toBe(false);
  });

  it('bloqueia utilizador sem role necessária', () => {
    reflector.getAllAndOverride.mockReturnValueOnce([Role.ADMIN]);
    expect(guard.canActivate(createContext({ roles: [Role.PLAYER] }))).toBe(false);
  });

  it('permite utilizador com role necessária', () => {
    reflector.getAllAndOverride.mockReturnValueOnce([Role.ADMIN, Role.PLAYER]);
    expect(guard.canActivate(createContext({ roles: [Role.PLAYER] }))).toBe(true);
  });
});
