'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { call, errMsg, inr } from '@/lib/client';
import { CartSummary } from '@/components/CartSummary';
import { Cart, productHref } from '@/lib/types';

export default function CartPage() {
  const [cart, setCart] = useState<Cart | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => call<Cart>('cart').then(setCart).catch((e) => setErr(errMsg(e)));
  useEffect(() => { document.title = 'Shopping bag | MrsMuraari'; load(); }, []);

  const run = async (fn: () => Promise<Cart>) => {
    setBusy(true); setErr(null);
    try { setCart(await fn()); window.dispatchEvent(new Event('cart:changed')); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const qty = (itemId: number, quantity: number) => run(() => call<Cart>(`cart/items/${itemId}`, { method: 'PUT', body: { quantity } }));
  const remove = (itemId: number) => run(() => call<Cart>(`cart/items/${itemId}`, { method: 'DELETE' }));
  const apply = (e: React.FormEvent) => { e.preventDefault(); if (code.trim()) run(() => call<Cart>('cart/coupon', { body: { code: code.trim() } })).then(() => setCode('')); };
  const unapply = () => run(() => call<Cart>('cart/coupon', { method: 'DELETE' }));

  if (!cart) return <div className="section">{err ? <div className="alert error">{err}</div> : <div className="skeleton" style={{ height: 200 }} />}</div>;
  if (!cart.items.length) return (
    <div className="section" style={{ textAlign: 'center' }}>
      <h1>Your bag is empty</h1><p className="muted">Explore our latest collection and add something you love.</p>
      <Link className="btn" href="/shop">Continue shopping</Link>
    </div>
  );
  const blocked = cart.items.some((i) => i.outOfStock);
  return (
    <div className="section">
      <h1>Shopping bag ({cart.items.reduce((s, i) => s + i.quantity, 0)})</h1>
      {err && <div className="alert error">{err}</div>}
      <div className="two-col">
        <div className="stack">
          {cart.items.map((i) => (
            <div key={i.itemId} className="card row" style={{ padding: 12, alignItems: 'flex-start', gap: 14 }}>
              <Link href={productHref(i)}>{i.image ? <img src={i.image} alt="" width={90} height={115} style={{ objectFit: 'cover', borderRadius: 8 }} /> : <div style={{ width: 90, height: 115 }} className="skeleton" />}</Link>
              <div style={{ flex: 1 }}>
                <Link href={productHref(i)}><strong>{i.name}</strong></Link>
                <div className="small muted">{[i.size && `Size: ${i.size}`, i.color && `Colour: ${i.color}`].filter(Boolean).join(' · ')}</div>
                <div className="small muted">Sold by {i.sellerName}</div>
                <div style={{ margin: '6px 0' }}><span className="price">{inr(i.unitPrice)}</span>{i.mrp > i.unitPrice && <span className="mrp">{inr(i.mrp)}</span>}</div>
                {i.outOfStock && <div className="alert error small">{i.available > 0 ? `Only ${i.available} available — please reduce the quantity.` : 'Out of stock — please remove this item.'}</div>}
                <div className="row">
                  <select value={i.quantity} disabled={busy} onChange={(e) => qty(i.itemId, Number(e.target.value))} style={{ width: 80 }} aria-label="Quantity">
                    {Array.from({ length: Math.max(i.quantity, Math.min(10, Math.max(1, i.available))) }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}
                  </select>
                  <button className="btn small ghost" disabled={busy} onClick={() => remove(i.itemId)}>Remove</button>
                </div>
              </div>
              <strong>{inr(i.lineTotal)}</strong>
            </div>
          ))}
        </div>
        <CartSummary p={cart.pricing}>
          {cart.pricing.coupon ? (
            <div className="row between"><span className="badge ok">{cart.pricing.coupon.code} applied</span><button className="btn small ghost" onClick={unapply} disabled={busy}>Remove</button></div>
          ) : (
            <form onSubmit={apply} className="row"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Coupon code" style={{ flex: 1 }} /><button className="btn small outline" disabled={busy}>Apply</button></form>
          )}
          <Link href="/checkout" className={`btn ${blocked ? 'disabled' : ''}`} aria-disabled={blocked} onClick={(e) => blocked && e.preventDefault()} style={{ textAlign: 'center' }}>Proceed to checkout</Link>
          <Link href="/shop" className="small" style={{ textAlign: 'center' }}>Continue shopping</Link>
        </CartSummary>
      </div>
    </div>
  );
}
