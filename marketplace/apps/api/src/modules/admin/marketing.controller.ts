import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { decryptSecret, encryptSecret, hmacSha256 } from '../../common/crypto';
import { StorageService } from '../../common/infra/storage.service';
import { OpenAiClient } from '../ai/openai.client';
import { SeoService } from '../seo/seo.service';
import { env } from '../../config/env';
import { pageParams, toPage } from '../../common/util';
import { toNum } from '../../common/money';

/** Platforms offered by the legacy marketing centre. "live" ones can publish via API; others use webhook or manual mode. */
const PLATFORMS: Array<{ key: string; name: string; live?: boolean }> = [
  { key: 'facebook', name: 'Facebook Page', live: true }, { key: 'instagram', name: 'Instagram Business', live: true },
  { key: 'pinterest', name: 'Pinterest', live: true }, { key: 'telegram', name: 'Telegram Channel', live: true },
  { key: 'twitter', name: 'X (Twitter)' }, { key: 'linkedin', name: 'LinkedIn' }, { key: 'threads', name: 'Threads' }, { key: 'whatsapp', name: 'WhatsApp Channel' },
  { key: 'youtube', name: 'YouTube' }, { key: 'google_business', name: 'Google Business Profile' }, { key: 'reddit', name: 'Reddit' }, { key: 'quora', name: 'Quora' },
  { key: 'tiktok', name: 'TikTok' }, { key: 'snapchat', name: 'Snapchat' }, { key: 'tumblr', name: 'Tumblr' },
];
const CAPTION_LIMITS: Record<string, number> = { twitter: 270, pinterest: 480, instagram: 2100, facebook: 2500, linkedin: 2800, telegram: 1000, threads: 480 };

interface Creds { accessToken?: string; pageId?: string; igAccountId?: string; boardId?: string; botToken?: string; chatId?: string; webhookUrl?: string; webhookSecret?: string }

@Controller('admin/marketing')
export class MarketingController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly ai: OpenAiClient,
    private readonly seo: SeoService, private readonly storage: StorageService) {}

  // ───────── platforms ─────────
  @Get('platforms') @Admin('marketing.read')
  async platforms() {
    const rows = await this.prisma.marketingPlatform.findMany();
    return PLATFORMS.map((p) => {
      const r = rows.find((x) => x.platformKey === p.key);
      const creds = this.creds(r?.credentialsEnc);
      return { ...p, id: r?.id ?? null, isActive: r?.isActive ?? false, connectionStatus: r?.connectionStatus ?? 'disconnected', accountName: r?.accountName ?? null,
        accountId: r?.accountId ?? null, lastError: r?.lastError ?? null, configured: Object.fromEntries(Object.entries(creds).map(([k, v]) => [k, !!v])), settings: r?.settings ?? null };
    });
  }

  private creds(enc: string | null | undefined): Creds {
    if (!enc) return {};
    try { return JSON.parse(decryptSecret(enc)) as Creds; } catch { return {}; }
  }

  @Put('platforms/:key') @Admin('marketing.write')
  async savePlatform(@Param('key') key: string, @Body() b: Creds & { isActive?: boolean; accountName?: string; accountId?: string; settings?: Record<string, unknown> }, @CurrentPrincipal() p: Principal) {
    const def = PLATFORMS.find((x) => x.key === key);
    if (!def) throw new BadRequestException('Unknown platform');
    if (b.webhookUrl && !/^https:\/\//.test(b.webhookUrl)) throw new BadRequestException('Webhook URL must start with https://');
    const existing = await this.prisma.marketingPlatform.findUnique({ where: { platformKey: key } });
    const merged: Creds = { ...this.creds(existing?.credentialsEnc) };
    for (const k of ['accessToken', 'pageId', 'igAccountId', 'boardId', 'botToken', 'chatId', 'webhookUrl', 'webhookSecret'] as const) if (b[k] !== undefined && b[k] !== '••••') merged[k] = b[k] || undefined;
    const connected = !!(merged.accessToken || merged.botToken || merged.webhookUrl);
    const data = { platformName: def.name, isActive: !!b.isActive, accountName: b.accountName ?? existing?.accountName ?? null, accountId: b.accountId ?? existing?.accountId ?? null,
      credentialsEnc: encryptSecret(JSON.stringify(merged)), connectionStatus: connected ? 'connected' : 'disconnected', settings: (b.settings ?? existing?.settings ?? undefined) as Prisma.InputJsonValue, lastError: null };
    const row = await this.prisma.marketingPlatform.upsert({ where: { platformKey: key }, update: data, create: { platformKey: key, ...data } });
    await this.audit.record(p, 'marketing.platform.save', 'marketing_platform', row.id, undefined, { key, isActive: row.isActive, connected });
    return { ok: true, connectionStatus: row.connectionStatus };
  }

  @Post('platforms/:key/disconnect') @Admin('marketing.write')
  async disconnect(@Param('key') key: string, @CurrentPrincipal() p: Principal) {
    await this.prisma.marketingPlatform.updateMany({ where: { platformKey: key }, data: { credentialsEnc: null, connectionStatus: 'disconnected', isActive: false } });
    await this.audit.record(p, 'marketing.platform.disconnect', 'marketing_platform', key);
    return { ok: true };
  }

  @Post('platforms/:key/test') @Admin('marketing.write')
  async test(@Param('key') key: string) {
    const row = await this.prisma.marketingPlatform.findUnique({ where: { platformKey: key } });
    const c = this.creds(row?.credentialsEnc);
    try {
      if (key === 'telegram' && c.botToken) { const r = await this.json(`https://api.telegram.org/bot${c.botToken}/getMe`); return { ok: !!r.ok, account: r.result?.username }; }
      if ((key === 'facebook' || key === 'instagram') && c.accessToken) { const r = await this.json(`https://graph.facebook.com/v19.0/me?fields=id,name&access_token=${encodeURIComponent(c.accessToken)}`); return { ok: !!r.id, account: r.name }; }
      if (key === 'pinterest' && c.accessToken) { const r = await this.json('https://api.pinterest.com/v5/user_account', { headers: { Authorization: `Bearer ${c.accessToken}` } }); return { ok: !!r.username, account: r.username }; }
      if (c.webhookUrl) { const r = await this.webhook(c, { event: 'marketing.webhook.test_ping', platform: key, sentAt: new Date().toISOString() }); return { ok: r.ok, status: r.status }; }
      return { ok: false, message: 'No credentials saved for this platform.' };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  // ───────── posts ─────────
  @Get('posts') @Admin('marketing.read')
  async posts(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.MarketingPostWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.platform ? { platform: q.platform } : {}), ...(q.productId ? { productId: Number(q.productId) } : {}) };
    const [items, total] = await Promise.all([this.prisma.marketingPost.findMany({ where, orderBy: { id: 'desc' }, skip, take: pageSize }), this.prisma.marketingPost.count({ where })]);
    return toPage(items, total, page, pageSize);
  }

  @Get('unmarketed') @Admin('marketing.read')
  unmarketed(@Query('limit') limit?: string) {
    return this.prisma.product.findMany({ where: { status: 'ACTIVE', image: { not: null } }, orderBy: { createdAt: 'desc' }, take: Math.min(50, Number(limit) || 10),
      select: { id: true, name: true, image: true, priceFrom: true, createdAt: true } }).then(async (rows) => {
      const done = new Set((await this.prisma.marketingPost.findMany({ where: { productId: { in: rows.map((r) => r.id) } }, select: { productId: true } })).map((x) => x.productId));
      return rows.filter((r) => !done.has(r.id)).map((r) => ({ ...r, image: this.storage.url(r.image) }));
    });
  }

  /** AI caption + hashtags per platform for one product (draft posts, admin approves before publishing). */
  @Post('generate/:productId') @Admin('marketing.write')
  async generate(@Param('productId', ParseIntPipe) productId: number, @Body() b: { platforms?: string[]; tone?: string }) {
    const p = await this.prisma.product.findUniqueOrThrow({ where: { id: productId }, include: { category: { select: { name: true } } } });
    const url = `${env.webUrl}${await this.seo.productPath(p)}`;
    const platforms = (b.platforms?.length ? b.platforms : (await this.prisma.marketingPlatform.findMany({ where: { isActive: true } })).map((x) => x.platformKey))
      .filter((k) => PLATFORMS.some((x) => x.key === k));
    if (!platforms.length) throw new BadRequestException('Activate at least one platform or choose platforms.');
    const img = this.storage.url(p.image);
    const imageUrl = img ? (img.startsWith('http') ? img : `${env.webUrl}${img}`) : null;
    const created = [];
    for (const platform of platforms) {
      const { caption, hashtags } = await this.caption(p.name, p.category?.name ?? 'ethnic wear', toNum(p.priceFrom), (p.description ?? '').replace(/<[^>]+>/g, ' ').slice(0, 600), platform, b.tone ?? 'luxury');
      created.push(await this.prisma.marketingPost.create({ data: { productId, platform, campaignTitle: p.name, caption, hashtags, imageUrl, targetUrl: url, status: 'draft' } }));
    }
    return created;
  }

  private async caption(name: string, category: string, price: number, desc: string, platform: string, tone: string) {
    const limit = CAPTION_LIMITS[platform] ?? 1500;
    if (!this.ai.configured()) {
      return { caption: `${name} ✨\nHandpicked ${category} from MrsMuraari Collections${price ? ` at ₹${price.toFixed(0)}` : ''}. Shop now!`.slice(0, limit), hashtags: '#MrsMuraari #EthnicWear #IndianFashion' };
    }
    const r = await this.ai.chat([
      { role: 'system', content: 'You write social media captions for MrsMuraari Collections, an Indian ethnic fashion brand. Never invent discounts or facts. Reply as JSON {"caption": string, "hashtags": string}.' },
      { role: 'user', content: `Platform: ${platform} (max ${limit} characters). Tone: ${tone}. Product: ${name}. Category: ${category}. Price: ₹${price.toFixed(0)}. Details: ${desc}` },
    ]);
    try {
      const j = JSON.parse(String(r.message?.content ?? '{}').replace(/^```json\s*|```$/g, '')) as { caption?: string; hashtags?: string };
      return { caption: String(j.caption ?? name).slice(0, limit), hashtags: String(j.hashtags ?? '#MrsMuraari').slice(0, 500) };
    } catch { return { caption: String(r.message?.content ?? name).slice(0, limit), hashtags: '#MrsMuraari' }; }
  }

  @Put('posts/:id') @Admin('marketing.write')
  updatePost(@Param('id', ParseIntPipe) id: number, @Body() b: { caption?: string; hashtags?: string; imageUrl?: string; targetUrl?: string; scheduledAt?: string | null }) {
    return this.prisma.marketingPost.update({ where: { id }, data: { caption: b.caption, hashtags: b.hashtags, imageUrl: b.imageUrl, targetUrl: b.targetUrl,
      scheduledAt: b.scheduledAt === undefined ? undefined : b.scheduledAt ? new Date(b.scheduledAt) : null } });
  }

  @Post('posts/:id/approve') @Admin('marketing.write')
  approve(@Param('id', ParseIntPipe) id: number) { return this.prisma.marketingPost.update({ where: { id }, data: { status: 'approved' } }); }

  @Delete('posts/:id') @Admin('marketing.write')
  async deletePost(@Param('id', ParseIntPipe) id: number) { await this.prisma.marketingPost.delete({ where: { id } }); return { ok: true }; }

  @Post('posts/:id/publish') @Admin('marketing.write')
  async publish(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    const post = await this.prisma.marketingPost.findUniqueOrThrow({ where: { id } });
    if (post.status === 'published') return { ok: true, message: 'Already published.', post };
    const platform = await this.prisma.marketingPlatform.findUnique({ where: { platformKey: post.platform } });
    const c = this.creds(platform?.credentialsEnc);
    const text = [post.caption, post.hashtags, post.targetUrl].filter(Boolean).join('\n\n');
    try {
      const r = await this.send(post.platform, c, { text, caption: post.caption ?? '', imageUrl: post.imageUrl, link: post.targetUrl, title: post.campaignTitle ?? '' });
      const updated = await this.prisma.marketingPost.update({ where: { id }, data: r.manual
        ? { status: 'manual', errorMessage: null }
        : { status: 'published', publishedAt: new Date(), externalPostId: r.id ?? null, externalPostUrl: r.url ?? null, errorMessage: null } });
      await this.audit.record(p, 'marketing.post.publish', 'marketing_post', id, undefined, { platform: post.platform, manual: !!r.manual });
      return { ok: true, manual: !!r.manual, message: r.manual ? 'No live connection: copy the caption and post it manually.' : 'Published.', post: updated };
    } catch (e) {
      const msg = (e as Error).message.slice(0, 1000);
      await this.prisma.marketingPost.update({ where: { id }, data: { status: 'failed', errorMessage: msg, retryCount: { increment: 1 } } });
      if (platform) await this.prisma.marketingPlatform.update({ where: { id: platform.id }, data: { lastError: msg } });
      throw new BadRequestException(`Publishing failed: ${msg}`);
    }
  }

  private async json(url: string, init: RequestInit = {}): Promise<any> {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message ?? body?.description ?? body?.message ?? `HTTP ${res.status}`);
    return body;
  }

  private async webhook(c: Creds, payload: Record<string, unknown>) {
    const body = JSON.stringify(payload);
    const res = await fetch(c.webhookUrl!, { method: 'POST', body, signal: AbortSignal.timeout(20_000),
      headers: { 'Content-Type': 'application/json', ...(c.webhookSecret ? { 'X-Signature': hmacSha256(c.webhookSecret, body) } : {}) } });
    return { ok: res.ok, status: res.status };
  }

  private async send(platform: string, c: Creds, m: { text: string; caption: string; imageUrl: string | null; link: string | null; title: string }): Promise<{ id?: string; url?: string; manual?: boolean }> {
    if (platform === 'telegram' && c.botToken && c.chatId) {
      const r = m.imageUrl
        ? await this.json(`https://api.telegram.org/bot${c.botToken}/sendPhoto`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c.chatId, photo: m.imageUrl, caption: m.text.slice(0, 1024) }) })
        : await this.json(`https://api.telegram.org/bot${c.botToken}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c.chatId, text: m.text }) });
      return { id: String(r.result?.message_id ?? '') };
    }
    if (platform === 'facebook' && c.accessToken && c.pageId) {
      const params = new URLSearchParams({ access_token: c.accessToken, ...(m.imageUrl ? { url: m.imageUrl, caption: m.text } : { message: m.text, link: m.link ?? '' }) });
      const r = await this.json(`https://graph.facebook.com/v19.0/${c.pageId}/${m.imageUrl ? 'photos' : 'feed'}`, { method: 'POST', body: params });
      return { id: r.post_id ?? r.id, url: r.post_id ? `https://facebook.com/${r.post_id}` : undefined };
    }
    if (platform === 'instagram' && c.accessToken && c.igAccountId && m.imageUrl) {
      const container = await this.json(`https://graph.facebook.com/v19.0/${c.igAccountId}/media`, { method: 'POST',
        body: new URLSearchParams({ image_url: m.imageUrl, caption: m.text.slice(0, 2200), access_token: c.accessToken }) });
      for (let i = 0; i < 10; i++) {
        const s = await this.json(`https://graph.facebook.com/v19.0/${container.id}?fields=status_code&access_token=${encodeURIComponent(c.accessToken)}`);
        if (s.status_code === 'FINISHED') break;
        if (s.status_code === 'ERROR') throw new Error('Instagram could not process the image.');
        await new Promise((r) => setTimeout(r, 2000));
      }
      const r = await this.json(`https://graph.facebook.com/v19.0/${c.igAccountId}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: container.id, access_token: c.accessToken }) });
      return { id: r.id };
    }
    if (platform === 'pinterest' && c.accessToken && c.boardId && m.imageUrl) {
      const r = await this.json('https://api.pinterest.com/v5/pins', { method: 'POST', headers: { Authorization: `Bearer ${c.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ board_id: c.boardId, title: m.title.slice(0, 100), description: m.caption.slice(0, 500), link: m.link, media_source: { source_type: 'image_url', url: m.imageUrl } }) });
      return { id: r.id, url: r.id ? `https://www.pinterest.com/pin/${r.id}/` : undefined };
    }
    if (c.webhookUrl) {
      const r = await this.webhook(c, { event: 'marketing.post.publish', platform, ...m, sentAt: new Date().toISOString() });
      if (!r.ok) throw new Error(`Webhook returned HTTP ${r.status}`);
      return { id: `webhook-${Date.now()}` };
    }
    return { manual: true };
  }

  @Get('insights') @Admin('marketing.read')
  async insights() {
    const rows = await this.prisma.marketingPost.groupBy({ by: ['platform', 'status'], _count: { _all: true } });
    return rows.map((r) => ({ platform: r.platform, status: r.status, count: r._count._all }));
  }

  // ───────── backlinks ─────────
  @Get('backlinks') @Admin('seo.read')
  async backlinks(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.SeoBacklinkWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { OR: [{ sourceUrl: { contains: q.q } }, { domain: { contains: q.q } }] } : {}) };
    const [items, total] = await Promise.all([this.prisma.seoBacklink.findMany({ where, orderBy: { id: 'desc' }, skip, take: pageSize }), this.prisma.seoBacklink.count({ where })]);
    return toPage(items, total, page, pageSize);
  }

  @Post('backlinks') @Admin('seo.write')
  saveBacklink(@Body() b: { id?: number; sourceUrl: string; targetUrl: string; anchorText?: string; domainAuthority?: number; category?: string; notes?: string; relType?: string }) {
    let domain: string;
    try { domain = new URL(b.sourceUrl).hostname.replace(/^www\./, ''); new URL(b.targetUrl); } catch { throw new BadRequestException('Enter valid source and target URLs.'); }
    const data = { sourceUrl: b.sourceUrl, targetUrl: b.targetUrl, anchorText: b.anchorText ?? null, domain, domainAuthority: b.domainAuthority ?? null, category: b.category ?? null, notes: b.notes ?? null, relType: b.relType ?? null };
    return b.id ? this.prisma.seoBacklink.update({ where: { id: b.id }, data }) : this.prisma.seoBacklink.create({ data });
  }

  @Delete('backlinks/:id') @Admin('seo.write')
  async deleteBacklink(@Param('id', ParseIntPipe) id: number) { await this.prisma.seoBacklink.delete({ where: { id } }); return { ok: true }; }

  /** Fetch the source page and confirm it still links to us (and whether it is nofollow). */
  @Post('backlinks/:id/check') @Admin('seo.write')
  async checkBacklink(@Param('id', ParseIntPipe) id: number) {
    const b = await this.prisma.seoBacklink.findUniqueOrThrow({ where: { id } });
    let status = 'lost'; let relType = b.relType;
    try {
      const res = await fetch(b.sourceUrl, { signal: AbortSignal.timeout(15_000), redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BacklinkChecker/1.0)' } });
      const html = (await res.text()).slice(0, 2_000_000);
      const target = new URL(b.targetUrl);
      const re = new RegExp(`<a\\b[^>]*href=["'][^"']*${target.hostname.replace(/^www\./, '').replace(/\./g, '\\.')}[^"']*["'][^>]*>`, 'i');
      const m = re.exec(html);
      if (m) { status = 'live'; relType = /rel=["'][^"']*nofollow/i.test(m[0]) ? 'nofollow' : 'dofollow'; }
    } catch { status = 'error'; }
    return this.prisma.seoBacklink.update({ where: { id }, data: { status, relType, lastCheckedAt: new Date() } });
  }

  @Get('backlinks/export') @Admin('seo.read')
  async exportBacklinks(@Res() res: Response) {
    const rows = await this.prisma.seoBacklink.findMany({ orderBy: { id: 'asc' } });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="backlinks.csv"');
    res.send(['source_url,target_url,anchor,domain,da,status,rel,last_checked', ...rows.map((r) =>
      [r.sourceUrl, r.targetUrl, r.anchorText, r.domain, r.domainAuthority, r.status, r.relType, r.lastCheckedAt?.toISOString()].map(esc).join(','))].join('\n'));
  }
}
