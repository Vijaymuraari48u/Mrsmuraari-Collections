import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { IMAGE_TYPES, StorageService } from '../../common/infra/storage.service';
import { CatalogService } from '../catalog/catalog.service';

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];

/** Port of legacy ReviewController / ReviewReminderModel rules. */
@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService, private readonly catalog: CatalogService) {}

  async forProduct(productId: number, page = 1, pageSize = 10) {
    const where = { productId, status: 'approved' };
    const [items, total, dist] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, rating: true, title: true, body: true, images: true, verifiedPurchase: true, adminReply: true, createdAt: true, user: { select: { name: true } } } }),
      this.prisma.review.count({ where }),
      this.prisma.review.groupBy({ by: ['rating'], where, _count: { _all: true } }),
    ]);
    const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((r) => [r, dist.find((d) => d.rating === r)?._count._all ?? 0]));
    return { items: items.map((r) => ({ ...r, images: (Array.isArray(r.images) ? (r.images as string[]) : []).map((i) => this.storage.url(i)), author: r.user?.name?.split(' ')[0] ?? 'Customer', user: undefined })), total, page, pageSize, distribution };
  }

  /** Customer may review an item they bought once it is delivered, once per order item. */
  private async eligibleItem(userId: number, orderItemId: number) {
    const item = await this.prisma.orderItem.findFirst({ where: { id: orderItemId, order: { userId } }, include: { order: { select: { status: true, id: true } }, review: true } });
    if (!item) throw new NotFoundException('Order item not found.');
    if (item.order.status !== OrderStatus.DELIVERED) throw new ForbiddenException('You can review this product after it is delivered.');
    if (item.review) throw new BadRequestException('You have already reviewed this product.');
    if (!item.productId) throw new BadRequestException('This product is no longer available.');
    return item;
  }

  async formData(userId: number, orderItemId: number) {
    const item = await this.eligibleItem(userId, orderItemId);
    return { orderItemId: item.id, productId: item.productId, productName: item.productName, image: this.storage.url(item.image), size: item.size, color: item.color };
  }

  async submit(userId: number, b: { orderItemId: number; rating: number; title?: string; body?: string }, files: Array<{ buffer: Buffer; mimetype: string; size: number }> = []) {
    const item = await this.eligibleItem(userId, Number(b.orderItemId));
    const rating = Math.floor(Number(b.rating));
    if (!(rating >= 1 && rating <= 5)) throw new BadRequestException('Please select a star rating between 1 and 5 stars.');
    const text = String(b.body ?? '').trim();
    if (text.length < 5) throw new BadRequestException('Please write a review with at least 5 characters.');
    if (text.length > 3000) throw new BadRequestException('Review text cannot exceed 3,000 characters.');
    if (files.length > 5) throw new BadRequestException('You can upload up to 5 images.');
    for (const f of files) {
      if (!IMAGE_MIMES.includes(f.mimetype)) throw new BadRequestException('Uploaded file must be a valid image (JPEG, PNG, or WebP).');
      if (f.size > 3 * 1024 * 1024) throw new BadRequestException('Uploaded image must not exceed 3MB in size.');
    }
    const images: string[] = [];
    for (const f of files) images.push(await this.storage.save('reviews', f, 3 * 1024 * 1024, IMAGE_TYPES));
    const review = await this.prisma.$transaction(async (tx) => {
      const r = await tx.review.create({ data: { productId: item.productId!, userId, orderId: item.order.id, orderItemId: item.id, rating, title: b.title?.trim().slice(0, 255) || null,
        body: text, images: images as Prisma.InputJsonValue, verifiedPurchase: true, status: 'pending' } });
      await tx.reviewReminder.updateMany({ where: { orderItemId: item.id }, data: { status: 'completed' } });
      return r;
    });
    return { ok: true, id: review.id, message: 'Thank you! Your review has been submitted and will appear after moderation.' };
  }

  /** Next pending reminder for the popup (not more often than once per 24h per reminder after dismissal). */
  async nextPopup(userId: number) {
    const dayAgo = new Date(Date.now() - 24 * 3600_000);
    const where: Prisma.ReviewReminderWhereInput = { userId, status: 'pending', OR: [{ dismissedAt: null }, { dismissedAt: { lt: dayAgo } }], orderItem: { review: null } };
    const [r, totalPending] = await Promise.all([
      this.prisma.reviewReminder.findFirst({ where, orderBy: { createdAt: 'asc' }, include: { orderItem: { include: { order: { select: { orderNumber: true, id: true } } } } } }),
      this.prisma.reviewReminder.count({ where }),
    ]);
    if (!r) return { show: false };
    const product = await this.prisma.product.findUnique({ where: { id: r.productId }, select: { slug: true, image: true } });
    await this.prisma.reviewReminder.update({ where: { id: r.id }, data: { lastRemindedAt: new Date(), reminderCount: { increment: 1 } } });
    return { show: true, reminder: { id: r.id, orderId: r.orderItem.order.id, orderNumber: r.orderItem.order.orderNumber, orderItemId: r.orderItemId, productId: r.productId,
      productName: r.orderItem.productName, productImage: this.storage.url(r.orderItem.image ?? product?.image ?? null), productSlug: product?.slug ?? '', totalPending } };
  }

  async dismiss(userId: number, reminderId: number) {
    const res = await this.prisma.reviewReminder.updateMany({ where: { id: reminderId, userId }, data: { dismissedAt: new Date() } });
    if (!res.count) throw new NotFoundException();
    return { status: 'success' };
  }

  async pendingForUser(userId: number) {
    return this.prisma.reviewReminder.findMany({ where: { userId, status: 'pending', orderItem: { review: null } }, orderBy: { createdAt: 'desc' },
      include: { orderItem: { select: { productName: true, image: true, size: true, color: true } } } });
  }

  // ───────── admin ─────────
  async adminList(q: { status?: string; productId?: number; rating?: number; q?: string; page: number; pageSize: number }) {
    const where: Prisma.ReviewWhereInput = {
      ...(q.status ? { status: q.status } : {}), ...(q.productId ? { productId: q.productId } : {}), ...(q.rating ? { rating: q.rating } : {}),
      ...(q.q ? { OR: [{ body: { contains: q.q } }, { title: { contains: q.q } }, { product: { name: { contains: q.q } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { product: { select: { name: true, slug: true } }, user: { select: { name: true, email: true } } } }),
      this.prisma.review.count({ where }),
    ]);
    return { items, total };
  }

  async moderate(ids: number[], status: 'approved' | 'rejected' | 'pending') {
    const rows = await this.prisma.review.findMany({ where: { id: { in: ids } }, select: { productId: true } });
    await this.prisma.review.updateMany({ where: { id: { in: ids } }, data: { status } });
    for (const pid of new Set(rows.map((r) => r.productId))) await this.catalog.refreshRating(pid);
    return { updated: rows.length };
  }

  async reply(id: number, text: string) {
    return this.prisma.review.update({ where: { id }, data: { adminReply: text?.trim() || null, adminRepliedAt: text?.trim() ? new Date() : null } });
  }

  async remove(id: number) {
    const r = await this.prisma.review.delete({ where: { id } });
    await this.catalog.refreshRating(r.productId);
    return { ok: true };
  }

  async adminCreate(b: { productId: number; name?: string; rating: number; title?: string; body: string; status?: string }) {
    const rating = Math.floor(Number(b.rating));
    if (!(rating >= 1 && rating <= 5)) throw new BadRequestException('Rating must be 1–5.');
    const r = await this.prisma.review.create({ data: { productId: b.productId, rating, title: b.title ?? null, body: b.body, status: b.status ?? 'approved', verifiedPurchase: false } });
    await this.catalog.refreshRating(b.productId);
    return r;
  }
}
