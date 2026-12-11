import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { EventEmitter } from 'events';

export interface DomainEventMap {
  'order.placed': { orderId: number };
  'order.confirmed': { orderId: number };
  'order.status': { orderId: number; from: string; to: string };
  'order.cancelled': { orderId: number; reason: string };
  'order.delivered': { orderId: number };
  'payment.captured': { orderId: number; amount: number };
  'payment.failed': { orderId: number; reason: string };
  'refund.processed': { orderId: number; amount: number };
  'shipment.update': { orderId: number; status: string; awb: string | null };
  'stock.low': { offerId: number; productId: number; name: string; available: number };
  'affiliate.commission': { affiliateId: number; orderId: number | null; amount: number; status: string };
  'vendor.sale': { vendorId: number; orderId: number; amount: number };
  'supplier.update': { supplierId: number; message: string };
  'affiliate.registered': { affiliateId: number };
  'vendor.registered': { vendorId: number };
  'razorpay.package-payment': { paymentId: string; orderId: string; amountPaise: number; notes: Record<string, string> };
}

/** In-process domain event bus. Listeners must never throw into the emitter. */
@Injectable()
export class DomainEvents {
  private readonly log = new Logger('Events');
  private readonly bus = new EventEmitter().setMaxListeners(50);

  emit<K extends keyof DomainEventMap>(name: K, payload: DomainEventMap[K]): void {
    this.bus.emit(name, payload);
  }

  on<K extends keyof DomainEventMap>(name: K, handler: (p: DomainEventMap[K]) => unknown): void {
    this.bus.on(name, (p: DomainEventMap[K]) => {
      Promise.resolve().then(() => handler(p)).catch((e) => this.log.error(`listener for ${name} failed: ${(e as Error).message}`));
    });
  }
}

@Global()
@Module({ providers: [DomainEvents], exports: [DomainEvents] })
export class EventsModule {}
