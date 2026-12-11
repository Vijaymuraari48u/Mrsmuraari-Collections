import { BadRequestException, Body, Controller, Get, Headers, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { Admin, CurrentPrincipal, OptionalAuth } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { PrismaService } from '../../common/prisma.service';
import { StoreContext } from '../stores/store-context';
import { AssistantService } from './assistant.service';
import { LANGUAGES, OpenAiClient } from './openai.client';
import { env } from '../../config/env';

/** Legacy limits: 20/h guests, 40/h signed-in users. The throttler applies the higher limit per IP. */
const HOURLY = { default: { ttl: 3600_000, limit: 40 } };

@Controller('ai')
export class AiController {
  constructor(private readonly assistant: AssistantService, private readonly ai: OpenAiClient) {}

  @Get('languages')
  languages() { return { enabled: this.ai.configured(), languages: LANGUAGES }; }

  @Post('chat') @Throttle(HOURLY) @OptionalAuth(['customer', 'affiliate'])
  chat(@Body() b: { sessionId: string; message: string; language?: string }, @CurrentPrincipal() p: Principal | null,
    @Headers('x-cart-token') cart: string | undefined, @StoreContext() storeId: number | null) {
    return this.assistant.handleTurn({ sessionId: b.sessionId, message: b.message, language: b.language, principal: p ?? null, cartToken: cart ?? null, storeId });
  }

  @Post('voice') @Throttle(HOURLY) @OptionalAuth(['customer', 'affiliate']) @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async voice(@UploadedFile() file: Express.Multer.File, @Body() b: { sessionId: string; language?: string }, @CurrentPrincipal() p: Principal | null,
    @Headers('x-cart-token') cart: string | undefined, @StoreContext() storeId: number | null) {
    if (!file?.buffer?.length) throw new BadRequestException('No audio received.');
    if (!/^audio\//.test(file.mimetype) && file.mimetype !== 'video/webm') throw new BadRequestException('Unsupported audio format.');
    const text = await this.ai.transcribe(file, b.language ?? 'en');
    if (!text) throw new BadRequestException('Sorry, I could not hear that clearly. Please try again.');
    const r = await this.assistant.handleTurn({ sessionId: b.sessionId, message: text, language: b.language, channel: 'voice', principal: p ?? null, cartToken: cart ?? null, storeId });
    return { transcript: text, ...r };
  }

  @Post('tts') @Throttle(HOURLY)
  async tts(@Body() b: { text: string; language?: string }, @Res() res: Response) {
    const text = String(b.text ?? '').trim();
    if (!text) throw new BadRequestException('Nothing to speak.');
    const audio = await this.ai.tts(text.slice(0, 1000), b.language ?? 'en');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(audio);
  }

  @Post('image-search') @Throttle({ default: { ttl: 3600_000, limit: 15 } }) @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 4 * 1024 * 1024 } }))
  image(@UploadedFile() file: Express.Multer.File, @Body() b: { hint?: string }, @StoreContext() storeId: number | null) {
    if (!file) throw new BadRequestException('Please choose an image.');
    return this.assistant.imageSearch(file, b.hint ?? '', storeId);
  }
}

@Controller('admin/ai')
export class AdminAiController {
  constructor(private readonly prisma: PrismaService, private readonly ai: OpenAiClient) {}

  @Get('usage') @Admin('ai.read')
  async usage(@Query('days') days?: string) {
    const since = new Date(Date.now() - Math.min(365, Number(days) || 30) * 86400_000);
    const rows = await this.prisma.aiUsageDaily.findMany({ where: { usageDate: { gte: since } }, orderBy: { usageDate: 'asc' } });
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const month = rows.filter((r) => r.usageDate >= monthStart).reduce((s, r) => s + Number(r.estimatedCostInr), 0);
    return { configured: this.ai.configured(), monthlyBudgetInr: env.openai.monthlyBudgetInr, monthSpendInr: Math.round(month * 100) / 100,
      budgetUsedPct: Math.round((month / env.openai.monthlyBudgetInr) * 1000) / 10, days: rows };
  }

  @Get('conversations') @Admin('ai.read')
  conversations(@Query('page') page?: string) {
    const p = Math.max(1, Number(page) || 1);
    return this.prisma.aiConversation.findMany({ orderBy: { updatedAt: 'desc' }, skip: (p - 1) * 30, take: 30, include: { _count: { select: { messages: true } } } });
  }

  @Get('conversations/messages') @Admin('ai.read')
  messages(@Query('id') id: string) {
    if (!/^\d+$/.test(String(id ?? ''))) throw new BadRequestException('Invalid id');
    return this.prisma.aiMessage.findMany({ where: { conversationId: BigInt(id) }, orderBy: { id: 'asc' } });
  }
}
