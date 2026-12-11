import { Global, Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { env } from '../../config/env';
import { D } from '../../common/money';

export const LANGUAGES: Record<string, { label: string; native: string; speech: string }> = {
  en: { label: 'English', native: 'English', speech: 'en-IN' },
  hi: { label: 'Hindi', native: 'हिन्दी', speech: 'hi-IN' },
  te: { label: 'Telugu', native: 'తెలుగు', speech: 'te-IN' },
  ta: { label: 'Tamil', native: 'தமிழ்', speech: 'ta-IN' },
  ml: { label: 'Malayalam', native: 'മലയാളം', speech: 'ml-IN' },
  kn: { label: 'Kannada', native: 'ಕನ್ನಡ', speech: 'kn-IN' },
};

const USD_TO_INR = 85;
const DAILY_BUDGET_INR = Number(process.env.AI_DAILY_BUDGET_INR ?? 120);

export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: unknown[]; tool_call_id?: string; name?: string }
export interface ToolDef { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

/** Thin OpenAI REST client with budget enforcement and daily usage accounting (port of OpenAiClientService). */
@Injectable()
export class OpenAiClient {
  private readonly log = new Logger('OpenAI');
  constructor(private readonly prisma: PrismaService) {}

  configured() { return !!env.openai.apiKey; }

  redact(text: string) {
    let t = text;
    if (env.openai.apiKey) t = t.split(env.openai.apiKey).join('[REDACTED]');
    return t.replace(/sk-[a-zA-Z0-9_-]{10,}/g, '[REDACTED]');
  }

  /** Deterministic language detection (script ranges + romanised shopping phrases). */
  detectLanguage(text: string, conversationLang: string | null = null): { language: string; confidence: number; status: 'success' | 'failed' } {
    const t = text.trim();
    if (t.length < 2) return { language: conversationLang || 'en', confidence: 0.2, status: 'failed' };
    const scripts: Array<[RegExp, string]> = [[/\p{Script=Devanagari}/u, 'hi'], [/\p{Script=Telugu}/u, 'te'], [/\p{Script=Tamil}/u, 'ta'], [/\p{Script=Malayalam}/u, 'ml'], [/\p{Script=Kannada}/u, 'kn']];
    for (const [re, code] of scripts) if (re.test(t)) return { language: code, confidence: 1, status: 'success' };
    const lower = t.toLowerCase();
    const roman: Record<string, RegExp> = {
      hi: /\b(mujhe|dikhao|dikhaiye|chahiye|kitna|kitne|kaunsa|saree dikhao|kurti dikhao|namaste|bhaiya|behen|sasta|accha)\b/u,
      te: /\b(naaku|chupinchandi|chupinchu|entha|cheera|cheeralu|kavali|namaskaram|bagundi|evaru|ekkada)\b/u,
      ta: /\b(enakku|kaattungal|kaattu|evvalavu|pudavai|saree venum|venum|vanakkam|nalla)\b/u,
      ml: /\b(enikku|kaanikku|kanikku|ethra|sari venam|venam|namaskaram|nalla)\b/u,
      kn: /\b(nanage|torisi|torsi|eshtu|seere|beku|namaskara|chennagide)\b/u,
    };
    for (const [code, re] of Object.entries(roman)) if (re.test(lower)) return { language: code, confidence: 0.85, status: 'success' };
    if (!/[\p{L}\p{N}]/u.test(t)) return { language: conversationLang || 'en', confidence: 0.2, status: 'failed' };
    if (/^[\d\s₹.,-]+$/u.test(t) && conversationLang) return { language: conversationLang, confidence: 0.8, status: 'success' };
    return { language: 'en', confidence: 0.9, status: 'success' };
  }

  chatCostInr(tokensIn: number, tokensOut: number) {
    return Math.round(((tokensIn * 0.15) / 1e6 + (tokensOut * 0.6) / 1e6) * USD_TO_INR * 10000) / 10000;
  }

  async withinBudget(): Promise<boolean> {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [month, day] = await Promise.all([
      this.prisma.aiUsageDaily.aggregate({ where: { usageDate: { gte: monthStart } }, _sum: { estimatedCostInr: true } }),
      this.prisma.aiUsageDaily.findUnique({ where: { usageDate: today } }),
    ]);
    return D(month._sum.estimatedCostInr ?? 0).lessThan(env.openai.monthlyBudgetInr) && D(day?.estimatedCostInr ?? 0).lessThan(DAILY_BUDGET_INR);
  }

  async recordUsage(u: { tokensIn?: number; tokensOut?: number; costInr?: number; voice?: boolean; image?: boolean; tts?: boolean }) {
    const now = new Date();
    const usageDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const inc = { totalRequests: { increment: 1 }, totalTokensIn: { increment: BigInt(u.tokensIn ?? 0) }, totalTokensOut: { increment: BigInt(u.tokensOut ?? 0) },
      estimatedCostInr: { increment: new Prisma.Decimal(u.costInr ?? 0) }, voiceRequests: { increment: u.voice ? 1 : 0 }, imageSearches: { increment: u.image ? 1 : 0 }, ttsRequests: { increment: u.tts ? 1 : 0 } };
    await this.prisma.aiUsageDaily.upsert({ where: { usageDate }, update: inc, create: { usageDate, totalRequests: 1, totalTokensIn: BigInt(u.tokensIn ?? 0), totalTokensOut: BigInt(u.tokensOut ?? 0),
      estimatedCostInr: u.costInr ?? 0, voiceRequests: u.voice ? 1 : 0, imageSearches: u.image ? 1 : 0, ttsRequests: u.tts ? 1 : 0 } }).catch((e) => this.log.warn(`usage write failed: ${(e as Error).message}`));
  }

  private async guard() {
    if (!this.configured()) throw new ServiceUnavailableException('The AI assistant is not configured.');
    if (!(await this.withinBudget())) throw new ServiceUnavailableException('The AI assistant is temporarily unavailable. Please try again later.');
  }

  private async post(path: string, body: string | FormData, json = true): Promise<Response> {
    let last: Error | null = null;
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const res = await fetch(`${env.openai.baseUrl}${path}`, { method: 'POST', body, signal: AbortSignal.timeout(25_000),
          headers: { Authorization: `Bearer ${env.openai.apiKey}`, ...(json ? { 'Content-Type': 'application/json' } : {}) } });
        if ((res.status === 429 || res.status >= 500) && attempt < 2) { await new Promise((r) => setTimeout(r, 700 * (attempt + 1))); continue; }
        if (!res.ok) throw new Error(this.redact(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`));
        return res;
      } catch (e) { last = e as Error; if (attempt < 2) await new Promise((r) => setTimeout(r, 700 * (attempt + 1))); }
    }
    throw new ServiceUnavailableException(last ? this.redact(last.message) : 'OpenAI request failed');
  }

  async chat(messages: ChatMessage[], tools?: ToolDef[], model = env.openai.chatModel) {
    await this.guard();
    const res = await this.post('/chat/completions', JSON.stringify({ model, messages, ...(tools?.length ? { tools, tool_choice: 'auto' } : {}), temperature: 0.4, max_tokens: 700 }));
    const data = (await res.json()) as { choices: Array<{ message: ChatMessage & { tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }>; usage?: { prompt_tokens: number; completion_tokens: number } };
    const tokensIn = data.usage?.prompt_tokens ?? 0; const tokensOut = data.usage?.completion_tokens ?? 0;
    const costInr = this.chatCostInr(tokensIn, tokensOut);
    await this.recordUsage({ tokensIn, tokensOut, costInr });
    return { message: data.choices[0]?.message, tokensIn, tokensOut, costInr };
  }

  async vision(base64: string, mime: string, prompt: string) {
    await this.guard();
    const res = await this.post('/chat/completions', JSON.stringify({ model: env.openai.visionModel, max_tokens: 300, response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}`, detail: 'low' } }] }] }));
    const data = (await res.json()) as { choices: Array<{ message: { content: string } }>; usage?: { prompt_tokens: number; completion_tokens: number } };
    const tokensIn = data.usage?.prompt_tokens ?? 0; const tokensOut = data.usage?.completion_tokens ?? 0;
    await this.recordUsage({ tokensIn, tokensOut, costInr: this.chatCostInr(tokensIn, tokensOut), image: true });
    try { return JSON.parse(data.choices[0]?.message?.content ?? '{}') as Record<string, unknown>; } catch { return {}; }
  }

  async transcribe(file: { buffer: Buffer; mimetype: string; originalname?: string }, language = 'en'): Promise<string> {
    await this.guard();
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname || 'audio.webm');
    form.append('model', env.openai.transcribeModel);
    if (LANGUAGES[language]) form.append('language', language);
    const res = await this.post('/audio/transcriptions', form, false);
    const data = (await res.json()) as { text?: string };
    await this.recordUsage({ costInr: 0.25, voice: true });
    return (data.text ?? '').trim();
  }

  async tts(text: string, language = 'en', voice = 'coral'): Promise<Buffer> {
    await this.guard();
    const instructions = `Speak clearly and warmly in ${LANGUAGES[language]?.label ?? 'English'} with a natural Indian accent.`;
    const res = await this.post('/audio/speech', JSON.stringify({ model: env.openai.ttsModel, voice, input: text.slice(0, 1500), instructions, response_format: 'mp3' }));
    const buf = Buffer.from(await res.arrayBuffer());
    await this.recordUsage({ costInr: Math.round(text.length * 0.0012 * 100) / 100, tts: true });
    return buf;
  }
}

@Global()
@Module({ providers: [OpenAiClient], exports: [OpenAiClient] })
export class OpenAiModule {}
