'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { call, errMsg, inr } from '@/lib/client';
import { CartSummary } from '@/components/CartSummary';
import { Address, Cart, INDIAN_STATES } from '@/lib/types';
import { loadRazorpay } from '@/lib/razorpay';

interface Me { name: string; email: string; phone: string | null }
interface RzpPayload { orderNumber: string; razorpay: { key: string; orderId: string; amount: number; currency: string; name: string; description: string; prefill: Record<string, string> } }

const EMPTY = { firstName: '', lastName: '', phone: '', addressLine: '', addressLine2: '', landmark: '', city: '', state: '', pincode: '' };

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<Cart | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<number | 'new'>('new');
  const [addr, setAddr] = useState(EMPTY);
  const [contact, setContact] = useState({ email: '', name: '', phone: '' });
  const [consent, setConsent] = useState(false);
  const [save, setSave] = useState(true);
  const [notes, setNotes] = useState('');
  const [pm, setPm] = useState<'cod' | 'razorpay'>('razorpay');
  const [cod, setCod] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Checkout | MrsMuraari';
    call<Cart>('cart').then(setCart).catch((e) => setErr(errMsg(e)));
    call<Record<string, unknown>>('content/settings').then((s) => setCod(!['0', 'false', 'no', 'off'].includes(String(s.cod_enabled ?? '1').toLowerCase()))).catch(() => {});
    call<Me>('account/me').then((u) => {
      setMe(u);
      call<Address[]>('account/addresses').then((list) => { setAddresses(list); const d = list.find((a) => a.isDefault) ?? list[0]; if (d) setAddressId(d.id); }).catch(() => {});
    }).catch(() => setMe(null));
  }, []);

  const pincode = addressId === 'new' ? addr.pincode : addresses.find((a) => a.id === addressId)?.pincode ?? '';
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(pincode)) { setPinMsg(null); return; }
    call<{ serviceable?: boolean; message?: string }>('shipping/serviceability', { query: { pincode, value: cart?.pricing.grandTotal } })
      .then((r) => setPinMsg(r.serviceable === false ? r.message ?? 'Sorry, we do not deliver to this PIN code yet.' : null)).catch(() => setPinMsg(null));
    if (addressId === 'new' && (!addr.city || !addr.state)) {
      call<{ city?: string; district?: string; state?: string }>(`shipping/pincode/${pincode}`).then((r) => setAddr((a) => ({ ...a, city: a.city || r.city || r.district || '', state: a.state || r.state || '' }))).catch(() => {});
    }
  }, [pincode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Guest contact capture for abandoned-cart reminders (only used when the customer ticks consent).
  const saveContact = () => { if (!me && contact.email) call('cart/contact', { body: { ...contact, marketingConsent: consent } }).catch(() => {}); };

  const place = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!cart?.items.length) return setErr('Your cart is empty.');
    if (pinMsg) return setErr(pinMsg);
    setBusy(true);
    try {
      saveContact();
      const body = {
        paymentMethod: pm, notes: notes || undefined,
        ...(me ? {} : { email: contact.email, name: contact.name || `${addr.firstName} ${addr.lastName}`.trim(), phone: contact.phone || addr.phone }),
        ...(addressId === 'new' ? { address: { ...addr, country: 'India' }, saveAddress: !!me && save } : { addressId }),
      };
      const r = await call<{ next?: string; orderNumber: string } & Partial<RzpPayload>>('checkout/place', { body });
      window.dispatchEvent(new Event('cart:changed'));
      if (pm === 'cod' || !r.razorpay) { router.push(r.next ?? `/checkout/success/${r.orderNumber}`); return; }
      if (!(await loadRazorpay()) || !window.Razorpay) throw new Error('Could not load the payment window. Please check your connection and try again.');
      const success = `/checkout/success/${r.orderNumber}${me ? '' : `?email=${encodeURIComponent(contact.email)}`}`;
      const rzp = new window.Razorpay({
        key: r.razorpay.key, order_id: r.razorpay.orderId, amount: r.razorpay.amount, currency: r.razorpay.currency, name: r.razorpay.name, description: r.razorpay.description,
        prefill: r.razorpay.prefill, theme: { color: '#240E4E' },
        handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try { await call('checkout/verify-payment', { body: resp }); router.push(success); }
          catch (x) { setErr(errMsg(x)); setBusy(false); }
        },
        modal: { ondismiss: () => { setBusy(false); setErr('Payment was cancelled. Your order is saved — you can try paying again.'); } },
      });
      rzp.on('payment.failed', () => setErr('Payment failed. Please try again or choose Cash on Delivery.'));
      rzp.open();
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };

  if (!cart) return <div className="section">{err ? <div className="alert error">{err}</div> : <div className="skeleton" style={{ height: 240 }} />}</div>;
  if (!cart.items.length) return <div className="section" style={{ textAlign: 'center' }}><h1>Your bag is empty</h1><Link href="/shop" className="btn">Continue shopping</Link></div>;
  const f = (k: keyof typeof EMPTY) => ({ value: addr[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setAddr({ ...addr, [k]: k === 'pincode' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value }) });

  return (
    <form className="section" onSubmit={place}>
      <h1>Checkout</h1>
      <div className="two-col">
        <div className="stack">
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Contact</h3>
            {me ? <div>{me.name} · {me.email}</div> : (
              <>
                <div className="small muted">Have an account? <Link href="/login?next=/checkout"><u>Sign in</u></Link> for faster checkout.</div>
                <div className="grid grid-2">
                  <label className="fld"><span className="lbl">Email</span><input type="email" required value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} onBlur={saveContact} /></label>
                  <label className="fld"><span className="lbl">Mobile</span><input type="tel" required value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} onBlur={saveContact} /></label>
                </div>
                <label className="row small" style={{ fontWeight: 400 }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: 'auto' }} /> Email me a reminder if I don&apos;t finish my order, plus offers.</label>
              </>
            )}
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Delivery address</h3>
            {addresses.map((a) => (
              <label key={a.id} className="row" style={{ alignItems: 'flex-start', fontWeight: 400, border: '1px solid var(--line)', borderRadius: 8, padding: 10 }}>
                <input type="radio" name="addr" checked={addressId === a.id} onChange={() => setAddressId(a.id)} style={{ width: 'auto' }} />
                <span><strong>{a.recipientName}</strong> {a.isDefault && <span className="badge">Default</span>}<br /><span className="small">{[a.addressLine, a.addressLine2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ')}<br />{a.phone}</span></span>
              </label>
            ))}
            {addresses.length > 0 && <label className="row" style={{ fontWeight: 400 }}><input type="radio" name="addr" checked={addressId === 'new'} onChange={() => setAddressId('new')} style={{ width: 'auto' }} /> Use a new address</label>}
            {addressId === 'new' && (
              <div className="grid grid-2">
                <label className="fld"><span className="lbl">First name</span><input required {...f('firstName')} /></label>
                <label className="fld"><span className="lbl">Last name</span><input {...f('lastName')} /></label>
                <label className="fld"><span className="lbl">Mobile</span><input type="tel" required {...f('phone')} /></label>
                <label className="fld"><span className="lbl">PIN code</span><input required inputMode="numeric" {...f('pincode')} /></label>
                <label className="fld" style={{ gridColumn: '1 / -1' }}><span className="lbl">Address (house no, street, area)</span><input required {...f('addressLine')} /></label>
                <label className="fld"><span className="lbl">Address line 2</span><input {...f('addressLine2')} /></label>
                <label className="fld"><span className="lbl">Landmark</span><input {...f('landmark')} /></label>
                <label className="fld"><span className="lbl">City</span><input required {...f('city')} /></label>
                <label className="fld"><span className="lbl">State</span><select required {...f('state')}><option value="">Select state</option>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
                {me && <label className="row small" style={{ fontWeight: 400, gridColumn: '1 / -1' }}><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} style={{ width: 'auto' }} /> Save this address to my account</label>}
              </div>
            )}
            {pinMsg && <div className="alert error small">{pinMsg}</div>}
            <label className="fld"><span className="lbl">Order notes (optional)</span><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></label>
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <h3 style={{ margin: 0 }}>Payment</h3>
            <label className="row" style={{ fontWeight: 400 }}><input type="radio" name="pm" checked={pm === 'razorpay'} onChange={() => setPm('razorpay')} style={{ width: 'auto' }} /> Pay online (UPI, cards, net banking, wallets)</label>
            {cod && <label className="row" style={{ fontWeight: 400 }}><input type="radio" name="pm" checked={pm === 'cod'} onChange={() => setPm('cod')} style={{ width: 'auto' }} /> Cash on delivery</label>}
          </div>
        </div>
        <CartSummary p={cart.pricing}>
          <div className="stack small">{cart.items.map((i) => <div key={i.itemId} className="row between"><span>{i.name} × {i.quantity}</span><span>{inr(i.lineTotal)}</span></div>)}</div>
          {err && <div className="alert error">{err}</div>}
          <button className="btn" disabled={busy}>{busy ? 'Placing order…' : pm === 'cod' ? `Place order · ${inr(cart.pricing.grandTotal)}` : `Pay ${inr(cart.pricing.grandTotal)}`}</button>
          <div className="small muted">By placing your order you agree to our <Link href="/terms-conditions"><u>terms</u></Link> and <Link href="/refund-return"><u>return policy</u></Link>.</div>
        </CartSummary>
      </div>
    </form>
  );
}
