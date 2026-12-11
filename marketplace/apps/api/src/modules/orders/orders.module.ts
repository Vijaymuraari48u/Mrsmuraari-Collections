import { Global, Module } from '@nestjs/common';
import { AdminOrdersController, CheckoutController, CustomerOrdersController, PaymentWebhookController, TrackController } from './orders.controller';
import { CheckoutService } from './checkout.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { RazorpayService } from './razorpay.service';
import { InvoiceService } from './invoice.service';
import { CartService } from '../commerce/cart.service';
import { CouponService } from '../commerce/coupon.service';
import { PricingService } from '../commerce/pricing.service';
import { CartController, OffersController, WishlistController } from '../commerce/commerce.controller';

@Global()
@Module({
  controllers: [CartController, WishlistController, OffersController, CheckoutController, CustomerOrdersController, TrackController, AdminOrdersController, PaymentWebhookController],
  providers: [CartService, CouponService, PricingService, CheckoutService, OrderLifecycleService, RazorpayService, InvoiceService],
  exports: [CartService, CouponService, PricingService, CheckoutService, OrderLifecycleService, RazorpayService, InvoiceService],
})
export class OrdersModule {}
