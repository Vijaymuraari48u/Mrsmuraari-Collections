import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Principal } from './auth/auth.types';
import { PrismaService } from './prisma.service';
import { jsonSafe } from './util';

@Injectable()
export class AuditService {
  private readonly log = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}

  async record(actor: Principal | null | { typ: 'system' }, action: string, entity: string, entityId: string | number | null,
    before?: unknown, after?: unknown, ip?: string): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorType: actor?.typ ?? 'system',
          actorId: actor && 'sub' in actor ? actor.sub : null,
          action, entity,
          entityId: entityId === null ? null : String(entityId),
          before: before === undefined ? undefined : (jsonSafe(before) as Prisma.InputJsonValue),
          after: after === undefined ? undefined : (jsonSafe(after) as Prisma.InputJsonValue),
          ip,
        },
      });
    } catch (e) {
      this.log.warn(`audit write failed for ${action}: ${(e as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
