import * as bcrypt from 'bcryptjs';
import { D, round2, toPaise } from '../src/common/money';
import { hashPassword, passwordPolicyError, verifyPassword } from '../src/common/password';
import { orderNumber, slugify } from '../src/common/util';
import { CouponService } from '../src/modules/commerce/coupon.service';
import { PricingService } from '../src/modules/commerce/pricing.service';
import { OpenAiClient } from '../src/modules/ai/openai.client';
import { SeoService } from '../src/modules/seo/seo.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';

/** Rules ported from the PHP store must behave exactly like the legacy code. */

describe('money', () => {
  it('rounds half-up to 2 decimals like PHP round()', () => {
    expect(round2(D('2.675')).toString()).toBe('2.68');
    expect(round2(D('10.005')).toString()).toBe('10.01');
    expect(toPaise(D('499.99'))).toBe(49999);
  });
});

describe('passwords', () => {
  it('accepts legacy PHP $2y$ bcrypt hashes', async () => {
    const php = (await bcrypt.hash('Secret#2026', 10)).replace(/^\$2[ab]\$/, '$2y$');
    expect(await verifyPassword('Secret#2026', php)).toBe(true);
    expect(await verifyPassword('wrong-password', php)).toBe(false);
  });
  it('hashes new passwords with bcrypt and enforces the policy', async () => {
    const h = await hashPassword('Another#Pass1');
    expect(await verifyPassword('Another#Pass1', h)).toBe(true);
    expect(passwordPolicyError('short')).toBeTruthy();
  });
});

describe('order numbers and slugs', () => {
  it('keeps the legacy AUR-000123 format', () => {
    expect(orderNumber(123)).toBe('AUR-000123');
    expect(orderNumber(1234567)).toBe('AUR-1234567');
  });
  it('slugifies product names', () => expect(slugify('Kanjivaram Silk Saree – Red & Gold')).toMatch(/^kanjivaram-silk-saree-red-gold$/));
});

describe('coupon discount (legacy CouponModel::calculateDiscount)', () => {
  const svc = new CouponService({} as never);
  const c = (o: Partial<{ type: string; amount: number; maxDiscount: number | null; maxShippingDiscount: number | null }>) =>
    ({ type: 'percent', amount: D(0), maxDiscount: null, maxShippingDiscount: null, ...o, ...(o.amount !== undefined ? { amount: D(o.amount) } : {}),
      ...(o.maxDiscount ? { maxDiscount: D(o.maxDiscount) } : {}), ...(o.maxShippingDiscount ? { maxShippingDiscount: D(o.maxShippingDiscount) } : {}) }) as never;

  it('percent discount, capped by max_discount', () => {
    expect(svc.calculateDiscount(c({ type: 'percent', amount: 10 }), D(1999), D(0)).toString()).toBe('199.9');
    expect(svc.calculateDiscount(c({ type: 'percent', amount: 50, maxDiscount: 300 }), D(1000), D(0)).toString()).toBe('300');
  });
  it('fixed discount never exceeds the eligible subtotal', () => {
    expect(svc.calculateDiscount(c({ type: 'fixed', amount: 500 }), D(350), D(0)).toString()).toBe('350');
  });
  it('free shipping covers shipping, capped by max_shipping_discount', () => {
    expect(svc.calculateDiscount(c({ type: 'free_shipping' }), D(800), D(79)).toString()).toBe('79');
    expect(svc.calculateDiscount(c({ type: 'free_shipping', maxShippingDiscount: 50 }), D(800), D(79)).toString()).toBe('50');
  });
});

describe('cart pricing (legacy PricingService)', () => {
  const settings = (v: Record<string, number>) => ({ num: async (k: string, d = 0) => v[k] ?? d }) as never;
  const line = (price: number, qty: number) => ({ productId: 1, categoryId: null, unitPrice: D(price), quantity: qty });

  it('charges shipping below the free-shipping threshold and adds tax', async () => {
    const p = new PricingService(settings({ shipping_charge: 79, free_shipping_threshold: 999, tax_percent: 5 }), { validate: jest.fn() } as never);
    const r = await p.calculate([line(450, 2)], null, null);
    expect(r.subtotal.toNumber()).toBe(900);
    expect(r.shipping.toNumber()).toBe(79);
    expect(r.tax.toNumber()).toBe(45);
    expect(r.grandTotal.toNumber()).toBe(1024);
  });

  it('ships free at or above the threshold', async () => {
    const p = new PricingService(settings({ shipping_charge: 79, free_shipping_threshold: 999 }), { validate: jest.fn() } as never);
    expect((await p.calculate([line(999, 1)], null, null)).shipping.toNumber()).toBe(0);
  });

  it('applies a free-shipping coupon to shipping only', async () => {
    const coupon = { type: 'free_shipping', code: 'FREESHIP', amount: D(0) };
    const p = new PricingService(settings({ shipping_charge: 79, free_shipping_threshold: 999 }), { validate: async () => ({ valid: true, coupon, discount: D(79), eligibleSubtotal: D(500) }) } as never);
    const r = await p.calculate([line(500, 1)], 'FREESHIP', 1);
    expect(r.shipping.toNumber()).toBe(0);
    expect(r.shippingDiscount.toNumber()).toBe(79);
    expect(r.grandTotal.toNumber()).toBe(500);
  });

  it('drops an invalid coupon and reports why', async () => {
    const p = new PricingService(settings({}), { validate: async () => ({ valid: false, message: 'Coupon has expired.' }) } as never);
    const r = await p.calculate([line(100, 1)], 'OLD', 1);
    expect(r.couponRemoved).toBe(true);
    expect(r.couponMessage).toBe('Coupon has expired.');
    expect(r.grandTotal.toNumber()).toBe(100);
  });
});

describe('AI language detection (legacy OpenAiClientService::detectLanguage)', () => {
  const ai = new OpenAiClient({} as never);
  it.each([
    ['నాకు చీర కావాలి', 'te'], ['मुझे साड़ी चाहिए', 'hi'], ['எனக்கு புடவை', 'ta'], ['എനിക്ക് സാരി', 'ml'], ['ನನಗೆ ಸೀರೆ', 'kn'],
    ['mujhe saree dikhao', 'hi'], ['naaku cheera kavali', 'te'], ['show me silk sarees', 'en'],
  ])('%s → %s', (text, lang) => expect(ai.detectLanguage(text).language).toBe(lang));
  it('keeps the conversation language for bare numbers', () => expect(ai.detectLanguage('1500', 'ta').language).toBe('ta'));
  it('estimates chat cost in INR like legacy', () => expect(ai.chatCostInr(1_000_000, 0)).toBeCloseTo(12.75, 2));
});

describe('SEO URLs and Google Merchant mapping', () => {
  const prisma = { category: { findMany: async () => [{ id: 1, parentId: null, slug: 'sarees' }, { id: 2, parentId: 1, slug: 'silk-sarees' }] } };
  const seo = new SeoService(prisma as never, {} as never, {} as never);
  it('uses the parent category slug in product URLs (legacy category_url_slug)', async () => {
    expect(await seo.productPath({ slug: 'red-kanjivaram', categoryId: 2 })).toBe('/sarees/red-kanjivaram');
    expect(await seo.productPath({ slug: 'red-kanjivaram', categoryId: 1 })).toBe('/sarees/red-kanjivaram');
    expect(await seo.productPath({ slug: 'loose-item', categoryId: null })).toBe('/product/loose-item');
  });
  it('maps Google product categories, gender and age group', () => {
    expect(seo.gmcCategory('silk saree')).toBe('5434');
    expect(seo.gmcCategory('cotton kurti')).toBe('212');
    expect(seo.gmcCategory('gold necklace')).toBe('188');
    expect(seo.gmcGender('mens kurta')).toBe('male');
    expect(seo.gmcGender('earring set')).toBe('unisex');
    expect(seo.gmcAgeGroup('kids lehenga')).toBe('kids');
  });
});

describe('voice announcement quiet hours', () => {
  const make = (start: string, end: string) => new NotificationsService({} as never, { on: jest.fn() } as never, {} as never, {} as never,
    { get: async (k: string, d: string) => ({ voice_ann_quiet_start: start, voice_ann_quiet_end: end } as Record<string, string>)[k] ?? d } as never);
  it('handles overnight windows', async () => {
    const s = make('22:00', '07:00');
    expect(await s.isQuietHours('23:30')).toBe(true);
    expect(await s.isQuietHours('06:59')).toBe(true);
    expect(await s.isQuietHours('12:00')).toBe(false);
  });
  it('is off when not configured', async () => expect(await make('', '').isQuietHours('23:00')).toBe(false));
});

describe('checkout mobile numbers', () => {
  const { indianMobile } = require('../src/modules/orders/checkout.service');
  it('accepts the ways Indian customers type their number', () => {
    for (const v of ['9876543210', '+91 98765 43210', '+91-98765-43210', '098765 43210', '(+91) 98765 43210', '91 9876543210']) expect([v, indianMobile(v)]).toEqual([v, '9876543210']);
  });
  it('leaves numbers that are not 10-digit mobiles for the validator to refuse', () => {
    expect(indianMobile('12345')).toBe('12345');
    expect(/^[6-9]\d{9}$/.test(indianMobile('+91 12345 67890'))).toBe(false);
  });
});
