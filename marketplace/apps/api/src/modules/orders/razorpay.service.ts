import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { env } from '../../config/env';
import { hmacSha256, safeEqual } from '../../common/crypto';

/** Thin Razorpay REST client (orders, payments, refunds, signature checks). */
@Injectable()
export class RazorpayService {
  private readonly log = new Logger('Razorpay');
  get configured(): boolean { return !!(env.razorpay.keyId && env.razorpay.keySecret); }
  get keyId(): string { return env.razorpay.keyId; }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.configured) throw new ServiceUnavailableException('Online payment is not configured.');
    const res = await fetch(`${env.razorpay.apiBase}${path}`, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64')}` },
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      this.log.error(`${method} ${path} -> ${res.status} ${JSON.stringify(json?.error ?? json)}`);
      throw new BadRequestException(json?.error?.description ?? 'Payment gateway error.');
    }
    return json as T;
  }

  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    return this.call<{ id: string; amount: number; currency: string; status: string }>('POST', '/orders', { amount: amountPaise, currency: 'INR', receipt, notes, payment_capture: 1 });
  }

  fetchPayment(paymentId: string) { return this.call<{ id: string; order_id: string; status: string; amount: number; method: string }>('GET', `/payments/${paymentId}`); }

  refund(paymentId: string, amountPaise: number, notes: Record<string, string>) {
    return this.call<{ id: string; status: string; amount: number }>('POST', `/payments/${paymentId}/refund`, { amount: amountPaise, notes, speed: 'normal' });
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    if (!env.razorpay.keySecret || !signature) return false;
    return safeEqual(hmacSha256(env.razorpay.keySecret, `${orderId}|${paymentId}`), signature);
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!env.razorpay.webhookSecret || !signature) return false;
    return safeEqual(hmacSha256(env.razorpay.webhookSecret, rawBody), signature);
  }
}
