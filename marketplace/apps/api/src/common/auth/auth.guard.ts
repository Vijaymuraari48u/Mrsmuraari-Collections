import {
  applyDecorators, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Injectable, SetMetadata, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Principal, PrincipalType } from './auth.types';
import { TokenService } from './token.service';

const AUTH_META = 'mm:auth';
interface AuthMeta { types: PrincipalType[]; permission?: string; optional?: boolean }

export function extractToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7).trim();
  return null;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly tokens: TokenService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const meta = this.reflector.getAllAndOverride<AuthMeta>(AUTH_META, [ctx.getHandler(), ctx.getClass()]);
    if (!meta) return true;
    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const token = extractToken(req);
    const principal = token ? this.tokens.verify(token) : null;
    if (!principal) {
      if (meta.optional) return true;
      throw new UnauthorizedException('Please sign in.');
    }
    if (!meta.types.includes(principal.typ)) {
      if (meta.optional) return true;
      throw new ForbiddenException('You do not have access to this resource.');
    }
    if (meta.permission && principal.typ === 'admin') {
      const perms = principal.perms ?? [];
      const [area] = meta.permission.split('.');
      if (!perms.includes('*') && !perms.includes(meta.permission) && !perms.includes(`${area}.*`)) {
        throw new ForbiddenException(`Missing permission: ${meta.permission}`);
      }
    }
    req.principal = principal;
    return true;
  }
}

/** Require a signed-in principal of one of the given types (and optionally an admin permission). */
export const Auth = (types: PrincipalType | PrincipalType[], permission?: string) =>
  applyDecorators(SetMetadata(AUTH_META, { types: ([] as PrincipalType[]).concat(types), permission }), UseGuards(AuthGuard));

/** Attach the principal when a valid token is present, but allow anonymous access. */
export const OptionalAuth = (types: PrincipalType | PrincipalType[] = 'customer') =>
  applyDecorators(SetMetadata(AUTH_META, { types: ([] as PrincipalType[]).concat(types), optional: true }), UseGuards(AuthGuard));

export const Admin = (permission?: string) => Auth('admin', permission);

export const CurrentPrincipal = createParamDecorator((_d: unknown, ctx: ExecutionContext) =>
  ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal ?? null);

/** Narrowed helpers so controllers never trust IDs from the request body/params. */
export const CustomerId = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  const p = ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal;
  return p?.typ === 'customer' ? p.sub : null;
});

export const VendorCtx = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  const p = ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal;
  if (p?.typ !== 'vendor') throw new ForbiddenException();
  return { vendorId: p.vendorId, userId: p.sub, role: p.role };
});

export const AffiliateId = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  const p = ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal;
  if (p?.typ !== 'affiliate') throw new ForbiddenException();
  return p.sub;
});
