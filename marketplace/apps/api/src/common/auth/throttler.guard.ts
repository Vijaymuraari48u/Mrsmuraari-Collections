import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';
import { env } from '../../config/env';
import { Principal } from './auth.types';
import { extractToken } from './auth.guard';

const jwt = new JwtService({ secret: env.jwtSecret });

/**
 * Rate-limit key: signed-in requests are counted per account (e.g. `affiliate:12`), so limits such as
 * "5 withdrawals per 10 minutes" apply to each affiliate, not to everyone sharing an office or mobile network.
 * Anonymous requests (login, sign-up, password reset) are still counted per client IP.
 * The global guard runs before the per-route AuthGuard, so the token is verified here directly.
 */
export function throttleKey(req: { headers: Record<string, unknown>; ip?: string; ips?: string[] }): string {
  const token = extractToken(req as never);
  if (token) {
    try {
      const p = jwt.verify<Principal>(token);
      if (p?.typ && p.sub != null) return `${p.typ}:${p.sub}`;
    } catch { /* invalid or expired token: fall back to IP */ }
  }
  return `ip:${req.ips?.length ? req.ips[0] : req.ip ?? 'unknown'}`;
}

@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return throttleKey(req as never);
  }
}
