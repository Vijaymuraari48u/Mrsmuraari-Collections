import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { PrismaService } from '../../common/prisma.service';
import { Admin, Auth, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { SettingsService } from '../../common/settings.service';
import { OpenAiClient } from '../ai/openai.client';
import { NotificationsService } from './notifications.service';

const audienceOf = (p: Principal): { audience: string; audienceId: number | null } =>
  p.typ === 'admin' ? { audience: 'admin', audienceId: null } : p.typ === 'vendor' ? { audience: 'vendor', audienceId: p.vendorId } : { audience: p.typ, audienceId: p.sub };

/** Shared inbox for every portal: the principal decides whose notifications are visible. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get() @Auth(['customer', 'admin', 'vendor', 'affiliate'])
  async list(@CurrentPrincipal() p: Principal, @Query('unread') unread?: string) {
    const where = { ...audienceOf(p), ...(unread === '1' ? { readAt: null } : {}) };
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { id: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { ...audienceOf(p), readAt: null } }),
    ]);
    return { items, unread: unreadCount };
  }

  @Post('read') @Auth(['customer', 'admin', 'vendor', 'affiliate'])
  async read(@CurrentPrincipal() p: Principal, @Body() b: { ids?: string[] }) {
    const ids = (b.ids ?? []).filter((i) => /^\d+$/.test(String(i))).map((i) => BigInt(i));
    const r = await this.prisma.notification.updateMany({ where: { ...audienceOf(p), readAt: null, ...(ids.length ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    return { updated: r.count };
  }
}

const VOICE_KEYS = ['enabled', 'language', 'engine', 'gender', 'volume', 'rate', 'quiet_start', 'quiet_end', 'desktop_notify'];

@Controller('admin/voice-announcements')
export class VoiceAnnouncementsController {
  constructor(private readonly prisma: PrismaService, private readonly svc: NotificationsService, private readonly settings: SettingsService, private readonly ai: OpenAiClient) {}

  @Get() @Admin('voice.read')
  async dashboard(@Query('category') category?: string) {
    const [items, counts, settings, quiet] = await Promise.all([
      this.prisma.voiceAnnouncement.findMany({ where: category ? { category } : {}, orderBy: { id: 'desc' }, take: 50 }),
      this.prisma.voiceAnnouncement.groupBy({ by: ['category', 'status'], _count: { _all: true }, where: { createdAt: { gte: new Date(Date.now() - 86400_000) } } }),
      this.svc.voiceSettings(), this.svc.isQuietHours(),
    ]);
    return { items, counts, settings, quietHours: quiet };
  }

  /** Fallback polling for browsers without a socket connection (legacy /poll). */
  /** Announcements older than this are not spoken: after quiet hours or a weekend nobody wants hours of stale "new order" alerts read out. */
  static readonly SPEAK_WITHIN_MS = 30 * 60_000;

  @Get('poll') @Admin('voice.read')
  async poll() {
    if (await this.svc.isQuietHours()) return { items: [], quietHours: true };
    const since = new Date(Date.now() - VoiceAnnouncementsController.SPEAK_WITHIN_MS);
    // Old ones stay in the history as "expired" instead of being read out.
    await this.prisma.voiceAnnouncement.updateMany({ where: { status: 'queued', createdAt: { lt: since } }, data: { status: 'expired' } });
    const items = await this.prisma.voiceAnnouncement.findMany({ where: { status: 'queued', createdAt: { gte: since } }, orderBy: [{ priority: 'asc' }, { id: 'asc' }], take: 10 });
    return { items, quietHours: false };
  }

  @Post('mark-played/:id') @Admin('voice.read')
  async played(@Param('id') id: string) {
    if (!/^\d+$/.test(id)) throw new BadRequestException();
    // Atomic claim: only the first open admin tab gets claimed=true and plays it; the others skip it.
    const r = await this.prisma.voiceAnnouncement.updateMany({ where: { id: BigInt(id), status: 'queued' }, data: { status: 'played', playedAt: new Date() } });
    return { ok: true, claimed: r.count === 1 };
  }

  @Put('settings') @Admin('voice.write')
  async save(@Body() b: Record<string, string | number | boolean>) {
    for (const k of VOICE_KEYS) {
      if (b[k] === undefined) continue;
      let v = typeof b[k] === 'boolean' ? (b[k] ? '1' : '0') : String(b[k]);
      if ((k === 'quiet_start' || k === 'quiet_end') && v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new BadRequestException('Quiet hours must be in HH:MM format.');
      if (k === 'volume' || k === 'rate') v = String(Math.min(2, Math.max(0.1, Number(v) || 1)));
      await this.settings.set(`voice_ann_${k}`, v);
    }
    return this.svc.voiceSettings();
  }

  @Post('tts') @Admin('voice.read')
  async tts(@Body() b: { text: string; language?: string }, @Res() res: Response) {
    const cfg = await this.svc.voiceSettings();
    const audio = await this.ai.tts(String(b.text ?? '').slice(0, 500), b.language ?? cfg.language ?? 'en', cfg.gender === 'male' ? 'ash' : 'coral');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(audio);
  }

  @Post('test') @Admin('voice.write')
  async test() {
    await this.svc.voice({ eventKey: `test:${Date.now()}`, category: 'system', eventType: 'test', priority: 3, messageText: 'This is a test announcement from MrsMuraari voice centre.' });
    return { ok: true };
  }
}
