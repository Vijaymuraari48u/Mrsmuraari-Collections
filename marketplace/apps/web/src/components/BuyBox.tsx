'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errMsg } from '@/lib/client';
import { inr, pct } from '@/lib/format';

interface OfferView { offerId: number; sellerType: string; seller: { name: string; slug: string | null }; price: number; mrp: number; stock: number; handlingDays: number }
export interface Variant { id: number; sku: string; size: string | null; color: string | null; image: string | null; images: string[]; buyBox: OfferView | null; otherOffers: OfferView[]; stock: number }
interface P { id: number; name: string; image: string | null; images: string[]; priceFrom: number; mrpFrom: number; ratingAvg: number; ratingCount: number; isFreeShipping: boolean; brand: string | null }

export function BuyBox({ product: p, variants }: { product: P; variants: Variant[] }) {
  const router = useRouter();
  const sizes = useMemo(() => [...new Set(variants.map((v) => v.size).filter(Boolean))] as string[], [variants]);
  const colors = useMemo(() => [...new Set(variants.map((v) => v.color).filter(Boolean))] as string[], [variants]);
  const first = variants.find((v) => v.stock > 0) ?? variants[0];
  const [size, setSize] = useState<string | null>(sizes.length === 1 ? sizes[0] : first?.size ?? null);
  const [color, setColor] = useState<string | null>(first?.color ?? null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pin, setPin] = useState('');
  const [pinInfo, setPinInfo] = useState<string | null>(null);
  const variant = variants.find((v) => (v.size ?? null) === (sizes.length ? size : null) && (v.color ?? null) === (colors.length ? color : null)) ?? (variants.length === 1 ? variants[0] : null);
  const offer = variant?.buyBox ?? null;
  const images = [variant?.image, ...(variant?.images ?? []), p.image, ...p.images].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  const [active, setActive] = useState(0);
  const price = offer?.price ?? p.priceFrom; const mrp = offer?.mrp ?? p.mrpFrom; const off = pct(mrp, price);
  const available = (s: string | null, c: string | null) => variants.some((v) => (s === null || v.size === s) && (c === null || v.color === c) && v.stock > 0);

  const add = async (buyNow: boolean) => {
    if (!offer) { setMsg({ ok: false, text: sizes.length ? 'Please choose a size.' : 'This option is unavailable.' }); return; }
    setBusy(true); setMsg(null);
    try {
      await call('cart/items', { body: { offerId: offer.offerId, quantity: qty } });
      window.dispatchEvent(new Event('cart:changed'));
      if (buyNow) router.push('/checkout'); else setMsg({ ok: true, text: 'Added to your bag.' });
    } catch (e) { setMsg({ ok: false, text: errMsg(e) }); } finally { setBusy(false); }
  };
  const wishlist = async () => {
    try { await call('wishlist', { body: { productId: p.id } }); setMsg({ ok: true, text: 'Saved to your wishlist.' }); }
    catch (e) { setMsg({ ok: false, text: (e as { status?: number }).status === 401 ? 'Please sign in to use your wishlist.' : errMsg(e) }); }
  };
  const checkPin = async () => {
    if (!/^[1-9]\d{5}$/.test(pin)) { setPinInfo('Enter a valid 6-digit PIN code.'); return; }
    try {
      const r = await call<{ serviceable?: boolean; codAvailable?: boolean; message?: string }>('shipping/serviceability', { query: { pincode: pin, value: price } });
      setPinInfo(`${r.message ?? (r.serviceable === false ? 'Sorry, we do not deliver to this PIN code yet.' : 'Delivery available.')}${r.serviceable !== false && r.codAvailable ? ' Cash on delivery available.' : ''}`);
    } catch { setPinInfo('Could not check this PIN code right now.'); }
  };

  return (
    <>
      <div className="gallery">
        <div className="main">{images[active] && <img src={images[active]} alt={p.name} />}</div>
        {images.length > 1 && <div className="thumbs">{images.map((src, i) => <button key={src} className={i === active ? 'active' : ''} onClick={() => setActive(i)} aria-label={`Image ${i + 1}`}><img src={src} alt="" /></button>)}</div>}
      </div>
      <div className="stack">
        {p.brand && <div className="muted small">{p.brand}</div>}
        <h1>{p.name}</h1>
        {p.ratingCount > 0 && <div className="stars">{'★'.repeat(Math.round(p.ratingAvg))}{'☆'.repeat(5 - Math.round(p.ratingAvg))} <span className="muted small">{p.ratingAvg.toFixed(1)} · {p.ratingCount} reviews</span></div>}
        <div style={{ fontSize: '1.5rem' }}><span className="price">{inr(price)}</span>{off > 0 && <><span className="mrp">{inr(mrp)}</span><span className="off">{off}% off</span></>}</div>
        <div className="muted small">Inclusive of all taxes{p.isFreeShipping ? ' · Free shipping' : ''}</div>
        {colors.length > 0 && <div><label>Colour: {color}</label><div className="chips">{colors.map((c) => <button key={c} type="button" className={`chip ${c === color ? 'active' : ''}`} disabled={!available(size, c)} onClick={() => { setColor(c); setActive(0); }}>{c}</button>)}</div></div>}
        {sizes.length > 0 && <div><label>Size: {size ?? 'choose'}</label><div className="chips">{sizes.map((s) => <button key={s} type="button" className={`chip ${s === size ? 'active' : ''}`} disabled={!available(s, colors.length ? color : null)} onClick={() => setSize(s)}>{s}</button>)}</div></div>}
        <div className="row">
          <label style={{ margin: 0 }}>Qty</label>
          <select value={qty} onChange={(e) => setQty(Number(e.target.value))} style={{ width: 80 }}>{Array.from({ length: Math.max(1, Math.min(10, offer?.stock ?? 10)) }, (_, i) => <option key={i + 1}>{i + 1}</option>)}</select>
          {offer && offer.stock > 0 && offer.stock <= 5 && <span className="badge warn">Only {offer.stock} left</span>}
          {variant && !offer && <span className="badge bad">Unavailable</span>}
          {offer && offer.stock <= 0 && <span className="badge bad">Out of stock</span>}
        </div>
        <div className="row">
          <button className="btn" disabled={busy || !offer || offer.stock <= 0} onClick={() => add(false)}>Add to bag</button>
          <button className="btn outline" disabled={busy || !offer || offer.stock <= 0} onClick={() => add(true)}>Buy now</button>
          <button className="btn ghost" onClick={wishlist} aria-label="Add to wishlist">♡</button>
        </div>
        {msg && <div className={`alert ${msg.ok ? 'ok' : 'error'}`}>{msg.text} {msg.ok && <Link href="/cart"><u>View bag</u></Link>}</div>}
        {offer && <div className="small muted">Sold by <strong>{offer.seller.name}</strong>{offer.handlingDays ? ` · ships in ${offer.handlingDays} day(s)` : ''}</div>}
        {variant && variant.otherOffers.length > 0 && <details className="small"><summary>{variant.otherOffers.length} more seller(s)</summary>{variant.otherOffers.map((o) => <div key={o.offerId} className="row between" style={{ padding: '4px 0' }}><span>{o.seller.name}</span><span>{inr(o.price)}</span></div>)}</details>}
        <div className="card" style={{ padding: 12 }}>
          <label>Check delivery</label>
          <div className="row"><input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="PIN code" style={{ maxWidth: 140 }} inputMode="numeric" /><button className="btn small outline" onClick={checkPin}>Check</button></div>
          {pinInfo && <div className="small" style={{ marginTop: 6 }}>{pinInfo}</div>}
        </div>
      </div>
    </>
  );
}
