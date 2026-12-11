'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useLoad, PageHead, Kpi } from '@/components/admin/kit';
import { inr } from '@/lib/format';

export default function AffiliateDashboard() {
  const { data: me } = useLoad<any>('affiliate/me');
  const { data: s, error } = useLoad<any>('affiliate/dashboard');
  const { data: ann } = useLoad<any[]>('affiliate/announcements');
  const [copied, setCopied] = useState<string | null>(null);
  if (error) return <div className="alert error">{error}</div>;
  if (!me || !s) return <div className="skeleton" style={{ height: 200 }} />;
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1800); } catch { /* clipboard blocked */ } };
  const unread = (ann ?? []).filter((a) => !a.read).length;
  const share = me.referralLink ? `Shop MrsMuraari Collections with my code ${me.couponCode} for an extra discount: ${me.referralLink}` : '';
  return (
    <>
      <PageHead title={`Hi ${me.firstName || me.name.split(' ')[0]}`} />
      {me.couponCode && (
        <div className="card stack" style={{ padding: 16, marginBottom: 16 }}>
          <div className="row between" style={{ flexWrap: 'wrap' }}>
            <div><div className="small muted">Your coupon code</div><div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 1 }}>{me.couponCode}</div></div>
            <div><div className="small muted">Your commission</div><div style={{ fontSize: 26, fontWeight: 700 }}>{me.rate}%</div></div>
          </div>
          {me.referralLink && <div className="row" style={{ flexWrap: 'wrap' }}>
            <input readOnly value={me.referralLink} style={{ flex: 1, minWidth: 220 }} onFocus={(e) => e.target.select()} />
            <button className="btn small outline" onClick={() => copy(me.referralLink, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</button>
            <button className="btn small outline" onClick={() => copy(me.couponCode, 'code')}>{copied === 'code' ? 'Copied ✓' : 'Copy code'}</button>
            <a className="btn small" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
          </div>}
          <div className="small muted">Anyone who shops through your link or uses your code gets the discount, and the order is credited to you.</div>
        </div>
      )}
      {unread > 0 && <div className="alert info"><Link href="/affiliate/announcements"><u>{unread} new announcement{unread > 1 ? 's' : ''}</u></Link></div>}
      <div className="kpis">
        <Kpi label="Orders" value={s.orders} hint={s.lostCount ? `${s.lostCount} cancelled/returned` : undefined} />
        <Kpi label="Sales you drove" value={inr(s.sales)} />
        <Kpi label="Awaiting delivery" value={inr(s.awaiting)} />
        <Kpi label="In waiting period" value={inr(s.waiting)} />
        <Kpi label="Available to withdraw" value={inr(s.available)} hint={<Link href="/affiliate/wallet"><u>Withdraw</u></Link>} />
        <Kpi label="Being paid" value={inr(s.processing)} />
        <Kpi label="Paid to you" value={inr(s.paid)} />
        <Kpi label="Total earned" value={inr(s.profit)} />
      </div>
    </>
  );
}
