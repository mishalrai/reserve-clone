import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { can, isStaff } from '../rbac/permissions';
import { ACCESS_KEY, AccessRule, AuthUser } from './decorators';

interface AccessClaims {
  sub: string;
  sid: string;
}

/**
 * Global guard. A route with no access rule is refused, so forgetting a decorator fails closed.
 * The session row is read on every request, which makes revocation and role changes immediate.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rule) throw new ForbiddenException('Access rule missing');
    if (rule.kind === 'public') return true;

    const req = context.switchToHttp().getRequest();
    const user = await this.authenticate(req.headers['authorization']);
    req.user = user;

    const staff = isStaff(user.role);
    if (rule.kind === 'permissions') {
      if (!staff || !rule.permissions.every((p) => can(user.role, p))) throw new ForbiddenException();
    }
    // Staff accounts are useless without a verified second factor, except on the routes that set one up.
    const mfaExempt = rule.kind === 'authenticated' && rule.allowWithoutMfa;
    if (staff && !user.mfaVerified && !mfaExempt) {
      throw new ForbiddenException({ statusCode: 403, code: 'MFA_REQUIRED', message: 'Second factor required' });
    }
    return true;
  }

  private async authenticate(header: unknown): Promise<AuthUser> {
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw new UnauthorizedException();
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(header.slice(7));
    } catch {
      throw new UnauthorizedException();
    }
    const session = await this.prisma.session.findUnique({
      where: { id: claims.sid },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        mfaVerified: true,
        user: { select: { id: true, role: true, status: true } },
      },
    });
    if (
      !session ||
      session.userId !== claims.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException();
    }
    return { id: session.user.id, role: session.user.role, sessionId: session.id, mfaVerified: session.mfaVerified };
  }
}
