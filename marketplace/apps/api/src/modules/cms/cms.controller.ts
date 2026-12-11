import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { PrismaService } from '../../common/prisma.service';
import { Admin, CurrentPrincipal } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { SettingsService } from '../../common/settings.service';
import { MailService } from '../../common/infra/mail.service';
import { StorageService } from '../../common/infra/storage.service';
import { StoreContext } from '../stores/store-context';
import { pageParams, slugify, toPage } from '../../common/util';

/** Setting keys that must never be returned by the public settings endpoint. */
const PUBLIC_SETTING_PREFIXES = ['site_', 'social_', 'business_', 'announcement_', 'home_', 'seo_', 'theme_', 'footer_', 'contact_'];
const PUBLIC_SETTING_KEYS = ['about_content', 'faq_list', 'shipping_policy', 'refund_policy', 'cancellation_policy', 'terms_conditions', 'store_name', 'shipping_charge', 'free_shipping_threshold', 'tax_percent', 'cod_enabled', 'whatsapp_number', 'support_email', 'support_phone'];
const SECRET_SETTING = /(secret|password|token|api_key|apikey|private)/i;

@Controller('content')
export class PublicContentController {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly mail: MailService, private readonly storage: StorageService) {}

  private img<T extends { featuredImage: string | null }>(b: T): T { return { ...b, featuredImage: this.storage.url(b.featuredImage) }; }

  @Get('settings')
  async publicSettings(@StoreContext() storeId: number | null) {
    const all = await this.settings.all(storeId);
    return Object.fromEntries(Object.entries(all).filter(([k]) => !SECRET_SETTING.test(k) && (PUBLIC_SETTING_KEYS.includes(k) || PUBLIC_SETTING_PREFIXES.some((p) => k.startsWith(p)))));
  }

  @Get('announcements')
  announcements(@StoreContext() storeId: number | null) {
    const now = new Date();
    return this.prisma.announcementBarMessage.findMany({
      where: { isActive: true, AND: [{ OR: [{ startAt: null }, { startAt: { lte: now } }] }, { OR: [{ endAt: null }, { endAt: { gte: now } }] },
        { OR: [{ storeId: null }, ...(storeId ? [{ storeId }] : [])] }] },
      orderBy: [{ priority: 'asc' }, { sortOrder: 'asc' }], select: { id: true, messageText: true, linkUrl: true, openNewTab: true },
    });
  }

  @Get('blogs')
  async blogs(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q, 24);
    const where: Prisma.BlogWhereInput = { status: 'Published', ...(q.category ? { category: q.category } : {}), ...(q.q ? { title: { contains: q.q } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.blog.findMany({ where, orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }], skip, take: pageSize, omit: { content: true } }),
      this.prisma.blog.count({ where }),
    ]);
    return toPage(items.map((b) => this.img(b)), total, page, pageSize);
  }

  @Get('blogs/:slug')
  async blog(@Param('slug') slug: string) {
    const b = await this.prisma.blog.findFirst({ where: { slug, status: 'Published' } });
    if (!b) throw new NotFoundException('Article not found');
    await this.prisma.blog.update({ where: { id: b.id }, data: { viewsCount: { increment: 1 } } });
    const related = await this.prisma.blog.findMany({ where: { status: 'Published', id: { not: b.id }, ...(b.category ? { category: b.category } : {}) }, take: 3, orderBy: { publishedAt: 'desc' }, omit: { content: true } });
    return { ...this.img(b), related: related.map((r) => this.img(r)) };
  }

  @Post('contact') @Throttle({ default: { ttl: 3600_000, limit: 5 } })
  async contact(@Body() b: { name: string; email: string; subject: string; message: string; website?: string }) {
    if (b.website) return { ok: true }; // honeypot
    const name = String(b.name ?? '').trim(); const email = String(b.email ?? '').trim(); const subject = String(b.subject ?? '').trim(); const message = String(b.message ?? '').trim();
    if (name.length < 2 || name.length > 100) throw new BadRequestException('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Please enter a valid email address.');
    if (subject.length < 3 || subject.length > 150) throw new BadRequestException('Please enter a subject (3–150 characters).');
    if (message.length < 10 || message.length > 5000) throw new BadRequestException('Please enter a message of at least 10 characters.');
    await this.prisma.contactInquiry.create({ data: { name, email, subject, message } });
    const to = await this.settings.get('admin_notification_email');
    if (to) await this.mail.send({ to, subject: `New enquiry: ${subject}`, html: this.mail.layout('New contact enquiry',
      `<p><b>${this.mail.escape(name)}</b> (${this.mail.escape(email)})</p><p>${this.mail.escape(message).replace(/\n/g, '<br>')}</p>`) });
    return { ok: true, message: 'Thank you for contacting us. We will get back to you soon.' };
  }
}

@Controller('admin/content')
export class AdminContentController {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly audit: AuditService) {}

  // ── settings ──
  @Get('settings') @Admin('settings.read')
  async getSettings(@Query('storeId') storeId?: string) {
    const all = await this.settings.all(storeId ? Number(storeId) : null);
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, SECRET_SETTING.test(k) && v ? '••••••' : v]));
  }

  @Put('settings') @Admin('settings.write')
  async saveSettings(@Body() b: { values: Record<string, string | null>; storeId?: number }, @CurrentPrincipal() p: Principal) {
    const entries = Object.entries(b.values ?? {}).filter(([k, v]) => /^[a-z0-9_.]{2,100}$/.test(k) && v !== '••••••');
    for (const [k, v] of entries) await this.settings.set(k, v === null ? null : String(v), b.storeId ?? null);
    await this.audit.record(p, 'settings.update', 'settings', b.storeId ?? null, undefined, Object.fromEntries(entries.map(([k, v]) => [k, SECRET_SETTING.test(k) ? '[redacted]' : v])));
    return { updated: entries.length };
  }

  // ── blogs ──
  @Get('blogs') @Admin('content.read')
  async blogs(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.BlogWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.q ? { title: { contains: q.q } } : {}) };
    const [items, total] = await Promise.all([this.prisma.blog.findMany({ where, orderBy: { updatedAt: 'desc' }, skip, take: pageSize, omit: { content: true } }), this.prisma.blog.count({ where })]);
    return toPage(items, total, page, pageSize);
  }

  @Get('blogs/export') @Admin('content.read')
  async exportBlogs(@Res() res: Response) {
    const rows = await this.prisma.blog.findMany({ orderBy: { id: 'asc' }, omit: { content: true } });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="blogs.csv"');
    res.send(['id,title,slug,category,status,views,published_at', ...rows.map((r) => [r.id, r.title, r.slug, r.category, r.status, r.viewsCount, r.publishedAt?.toISOString()].map(esc).join(','))].join('\n'));
  }

  @Get('blogs/:id') @Admin('content.read')
  blog(@Param('id', ParseIntPipe) id: number) { return this.prisma.blog.findUniqueOrThrow({ where: { id } }); }

  @Post('blogs') @Admin('content.write')
  async createBlog(@Body() b: Prisma.BlogUncheckedCreateInput, @CurrentPrincipal() p: Principal) {
    if (!b.title?.trim()) throw new BadRequestException('Title is required.');
    const slug = await this.uniqueBlogSlug(b.slug || b.title);
    const blog = await this.prisma.blog.create({ data: { ...this.blogData(b), title: b.title.trim(), slug, publishedAt: b.status === 'Published' ? (b.publishedAt ?? new Date()) : null } });
    await this.audit.record(p, 'blog.create', 'blog', blog.id);
    return blog;
  }

  @Put('blogs/:id') @Admin('content.write')
  async updateBlog(@Param('id', ParseIntPipe) id: number, @Body() b: Prisma.BlogUncheckedUpdateInput & { slug?: string; title?: string; status?: string }, @CurrentPrincipal() p: Principal) {
    const cur = await this.prisma.blog.findUniqueOrThrow({ where: { id } });
    const slug = b.slug && b.slug !== cur.slug ? await this.uniqueBlogSlug(b.slug, id) : cur.slug;
    if (slug !== cur.slug) await this.prisma.urlRedirect.upsert({ where: { fromPath: `/blog/${cur.slug}` }, update: { toPath: `/blog/${slug}` }, create: { fromPath: `/blog/${cur.slug}`, toPath: `/blog/${slug}` } });
    const blog = await this.prisma.blog.update({ where: { id }, data: { ...this.blogData(b), ...(b.title ? { title: b.title } : {}), slug,
      publishedAt: b.status === 'Published' && !cur.publishedAt ? new Date() : undefined } });
    await this.audit.record(p, 'blog.update', 'blog', id);
    return blog;
  }

  @Delete('blogs/:id') @Admin('content.write')
  async deleteBlog(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    await this.prisma.blog.delete({ where: { id } });
    await this.audit.record(p, 'blog.delete', 'blog', id);
    return { ok: true };
  }

  private blogData(b: Record<string, any>) {
    const pick = ['excerpt', 'content', 'featuredImage', 'authorName', 'category', 'tags', 'status', 'isFeatured', 'seoTitle', 'metaDescription'];
    const out: Record<string, unknown> = {};
    for (const k of pick) if (b[k] !== undefined) out[k] = b[k];
    if (out.status && !['Draft', 'Published'].includes(String(out.status))) throw new BadRequestException('Status must be Draft or Published.');
    return out;
  }

  private async uniqueBlogSlug(base: string, excludeId?: number) {
    const root = slugify(base); let slug = root; let n = 1;
    while (await this.prisma.blog.findFirst({ where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) } })) slug = `${root}-${++n}`;
    return slug;
  }

  // ── announcement bar ──
  @Get('announcements') @Admin('content.read')
  announcements() { return this.prisma.announcementBarMessage.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }); }

  @Post('announcements') @Admin('content.write')
  createAnnouncement(@Body() b: Prisma.AnnouncementBarMessageUncheckedCreateInput) {
    if (!b.messageText?.trim() || !b.campaignName?.trim()) throw new BadRequestException('Campaign name and message are required.');
    if (b.startAt && b.endAt && new Date(b.endAt) < new Date(b.startAt)) throw new BadRequestException('End date must be after start date.');
    return this.prisma.announcementBarMessage.create({ data: { storeId: b.storeId ?? null, campaignName: b.campaignName, messageText: b.messageText, linkUrl: b.linkUrl ?? null,
      openNewTab: !!b.openNewTab, startAt: b.startAt ?? null, endAt: b.endAt ?? null, isActive: b.isActive ?? true, priority: b.priority ?? 10 } });
  }

  @Put('announcements/:id') @Admin('content.write')
  updateAnnouncement(@Param('id', ParseIntPipe) id: number, @Body() b: Prisma.AnnouncementBarMessageUncheckedUpdateInput) {
    const { id: _i, createdAt: _c, updatedAt: _u, ...data } = b as Record<string, unknown>;
    return this.prisma.announcementBarMessage.update({ where: { id }, data: data as Prisma.AnnouncementBarMessageUncheckedUpdateInput });
  }

  @Post('announcements/:id/toggle') @Admin('content.write')
  async toggleAnnouncement(@Param('id', ParseIntPipe) id: number) {
    const a = await this.prisma.announcementBarMessage.findUniqueOrThrow({ where: { id } });
    return this.prisma.announcementBarMessage.update({ where: { id }, data: { isActive: !a.isActive } });
  }

  @Post('announcements/reorder') @Admin('content.write')
  async reorderAnnouncements(@Body() b: { ids: number[] }) {
    await this.prisma.$transaction(b.ids.map((id, i) => this.prisma.announcementBarMessage.update({ where: { id: Number(id) }, data: { sortOrder: i } })));
    return { ok: true };
  }

  @Delete('announcements/:id') @Admin('content.write')
  async deleteAnnouncement(@Param('id', ParseIntPipe) id: number) { await this.prisma.announcementBarMessage.delete({ where: { id } }); return { ok: true }; }

  // ── contact inquiries ──
  @Get('inquiries') @Admin('content.read')
  async inquiries(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.ContactInquiryWhereInput = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([this.prisma.contactInquiry.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize }), this.prisma.contactInquiry.count({ where })]);
    return toPage(items, total, page, pageSize);
  }

  @Put('inquiries/:id') @Admin('content.write')
  inquiryStatus(@Param('id', ParseIntPipe) id: number, @Body() b: { status: string }) {
    if (!['new', 'read', 'replied', 'closed'].includes(b.status)) throw new BadRequestException('Invalid status');
    return this.prisma.contactInquiry.update({ where: { id }, data: { status: b.status } });
  }

  @Delete('inquiries/:id') @Admin('content.write')
  async deleteInquiry(@Param('id', ParseIntPipe) id: number) { await this.prisma.contactInquiry.delete({ where: { id } }); return { ok: true }; }

  // ── redirects ──
  @Get('redirects') @Admin('seo.read')
  async redirects(@Query() q: Record<string, string>) {
    const { page, pageSize, skip } = pageParams(q);
    const where: Prisma.UrlRedirectWhereInput = q.q ? { OR: [{ fromPath: { contains: q.q } }, { toPath: { contains: q.q } }] } : {};
    const [items, total] = await Promise.all([this.prisma.urlRedirect.findMany({ where, orderBy: { id: 'desc' }, skip, take: pageSize }), this.prisma.urlRedirect.count({ where })]);
    return toPage(items, total, page, pageSize);
  }

  @Post('redirects') @Admin('seo.write')
  createRedirect(@Body() b: { fromPath: string; toPath: string; statusCode?: number }) {
    const from = '/' + String(b.fromPath ?? '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
    if (from === '/' || !b.toPath) throw new BadRequestException('Both paths are required.');
    if (from === b.toPath) throw new BadRequestException('A redirect cannot point to itself.');
    return this.prisma.urlRedirect.upsert({ where: { fromPath: from }, update: { toPath: b.toPath, statusCode: b.statusCode === 302 ? 302 : 301 }, create: { fromPath: from, toPath: b.toPath, statusCode: b.statusCode === 302 ? 302 : 301 } });
  }

  @Delete('redirects/:id') @Admin('seo.write')
  async deleteRedirect(@Param('id', ParseIntPipe) id: number) { await this.prisma.urlRedirect.delete({ where: { id } }); return { ok: true }; }
}
