import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Admin, Auth, CurrentPrincipal, CustomerId } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { AuditService } from '../../common/audit.service';
import { pageParams, toPage } from '../../common/util';
import { ReviewsService } from './reviews.service';

@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('product/:id')
  product(@Param('id', ParseIntPipe) id: number, @Query('page') page?: string) { return this.reviews.forProduct(id, Math.max(1, Number(page) || 1)); }

  @Get('popup') @Auth('customer')
  popup(@CustomerId() uid: number) { return this.reviews.nextPopup(uid); }

  @Post('popup/:id/dismiss') @Auth('customer')
  dismiss(@CustomerId() uid: number, @Param('id', ParseIntPipe) id: number) { return this.reviews.dismiss(uid, id); }

  @Get('pending') @Auth('customer')
  pending(@CustomerId() uid: number) { return this.reviews.pendingForUser(uid); }

  @Get('form/:orderItemId') @Auth('customer')
  form(@CustomerId() uid: number, @Param('orderItemId', ParseIntPipe) id: number) { return this.reviews.formData(uid, id); }

  @Post() @Auth('customer') @UseInterceptors(FilesInterceptor('images', 5, { limits: { fileSize: 3 * 1024 * 1024 } }))
  submit(@CustomerId() uid: number, @Body() b: { orderItemId: number; rating: number; title?: string; body?: string }, @UploadedFiles() files: Express.Multer.File[] = []) {
    return this.reviews.submit(uid, b, files ?? []);
  }
}

@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService, private readonly audit: AuditService) {}

  @Get() @Admin('reviews.read')
  async list(@Query() q: Record<string, string>) {
    const { page, pageSize } = pageParams(q);
    const r = await this.reviews.adminList({ status: q.status, productId: Number(q.productId) || undefined, rating: Number(q.rating) || undefined, q: q.q, page, pageSize });
    return toPage(r.items, r.total, page, pageSize);
  }

  @Post() @Admin('reviews.write')
  create(@Body() b: { productId: number; rating: number; title?: string; body: string; status?: string }) { return this.reviews.adminCreate(b); }

  @Post('moderate') @Admin('reviews.write')
  async moderate(@Body() b: { ids: number[]; status: 'approved' | 'rejected' | 'pending' }, @CurrentPrincipal() p: Principal) {
    await this.audit.record(p, `review.${b.status}`, 'review', b.ids.join(','));
    return this.reviews.moderate(b.ids.map(Number), b.status);
  }

  @Put(':id/reply') @Admin('reviews.write')
  reply(@Param('id', ParseIntPipe) id: number, @Body() b: { reply: string }) { return this.reviews.reply(id, b.reply); }

  @Delete(':id') @Admin('reviews.write')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentPrincipal() p: Principal) {
    await this.audit.record(p, 'review.delete', 'review', id);
    return this.reviews.remove(id);
  }
}
