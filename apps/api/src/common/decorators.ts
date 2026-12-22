import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { Permission } from '../rbac/permissions';

export const ACCESS_KEY = 'access';

export type AccessRule =
  | { kind: 'public' }
  | { kind: 'authenticated'; allowWithoutMfa?: boolean }
  | { kind: 'permissions'; permissions: Permission[] };

/** No sign-in needed. */
export const Public = () => SetMetadata(ACCESS_KEY, { kind: 'public' } satisfies AccessRule);

/** Any signed-in user; data access is then limited by ownership inside the handler. */
export const Authenticated = (opts: { allowWithoutMfa?: boolean } = {}) =>
  SetMetadata(ACCESS_KEY, { kind: 'authenticated', ...opts } satisfies AccessRule);

/** Staff only: the caller's role must hold every listed permission. */
export const Permissions = (...permissions: Permission[]) =>
  SetMetadata(ACCESS_KEY, { kind: 'permissions', permissions } satisfies AccessRule);

export interface AuthUser {
  id: string;
  role: Role;
  sessionId: string;
  mfaVerified: boolean;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => {
  return ctx.switchToHttp().getRequest().ip;
});
