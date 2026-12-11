import { inr } from '@/lib/format';
import type { Pricing } from '@/lib/types';

export function CartSummary({ p, children }: { p: Pricing; children?: React.ReactNode }) {
  const toFree = p.freeShippingThreshold > 0 ? p.freeShippingThreshold - p.subtotal : 0;
  return (
    <div className="card stack" style={{ padding: 16 }}>
      <h3 style={{ margin: 0 }}>Order summary</h3>
      <div className="row between"><span>Subtotal</span><span>{inr(p.subtotal)}</span></div>
      {p.discount > 0 && <div className="row between" style={{ color: 'var(--ok)' }}><span>Discount{p.coupon ? ` (${p.coupon.code})` : ''}</span><span>−{inr(p.discount)}</span></div>}
      <div className="row between"><span>Shipping</span><span>{p.shipping > 0 ? inr(p.shipping) : <span style={{ color: 'var(--ok)' }}>Free</span>}</span></div>
      {p.shippingDiscount > 0 && <div className="small muted">Shipping discount applied: {inr(p.shippingDiscount)}</div>}
      {p.tax > 0 && <div className="row between"><span>Tax ({p.taxPercent}%)</span><span>{inr(p.tax)}</span></div>}
      <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} />
      <div className="row between" style={{ fontWeight: 700, fontSize: '1.1rem' }}><span>Total</span><span>{inr(p.grandTotal)}</span></div>
      {toFree > 0 && p.shipping > 0 && <div className="alert info small">Add {inr(toFree)} more for free shipping.</div>}
      {p.couponMessage && <div className={`alert ${p.couponRemoved ? 'error' : 'info'} small`}>{p.couponMessage}</div>}
      {children}
    </div>
  );
}
