import { Global, Injectable, Module } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { env } from '../../config/env';
import { Principal } from './auth.types';

const TTL: Record<Principal['typ'], string> = { customer: '30d', admin: '12h', vendor: '7d', affiliate: '7d' };

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(p: Principal): string {
    return this.jwt.sign(p as unknown as Record<string, unknown>, { expiresIn: TTL[p.typ] as any });
  }

  verify(token: string): Principal | null {
    try {
      return this.jwt.verify<Principal>(token);
    } catch {
      return null;
    }
  }
}

@Global()
@Module({
  imports: [JwtModule.registerAsync({ useFactory: () => ({ secret: env.jwtSecret, signOptions: { issuer: 'mm-api' } }) })],
  providers: [TokenService],
  exports: [TokenService],
})
export class TokenModule {}
