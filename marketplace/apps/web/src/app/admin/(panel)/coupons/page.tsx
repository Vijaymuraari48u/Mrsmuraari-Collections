'use client';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Crud, Field, cell } from '@/components/admin/kit';
import { inr } from '@/lib/format';

const FIELDS: Field[] = [
  { key: 'code', label: 'Code', required: true, help: 'Letters and numbers only.' }, { key: 'campaignName', label: 'Campaign name' },
  { key: 'type', label: 'Type', type: 'select', required: true, options: [['percent', 'Percentage off'], ['fixed', 'Fixed amount off'], ['free_shipping', 'Free shipping']] },
  { key: 'amount', label: 'Amount (% or ₹)', type: 'number' }, { key: 'maxDiscount', label: 'Max discount ₹ (for %)', type: 'number' },
  { key: 'maxShippingDiscount', label: 'Max shipping discount ₹', type: 'number' }, { key: 'minPurchase', label: 'Minimum order ₹', type: 'number' },
  { key: 'applicabilityType', label: 'Applies to', type: 'select', options: [['entire_store', 'Entire store'], ['specific_products', 'Specific products'], ['specific_categories', 'Specific categories']] },
  { key: 'productIds', label: 'Product IDs (comma separated)', type: 'tags' }, { key: 'categoryIds', label: 'Category IDs (comma separated)', type: 'tags' },
  { key: 'eligibilityType', label: 'Who can use it', type: 'select', options: [['everyone', 'Everyone'], ['new_customers', 'New customers'], ['existing_customers', 'Existing customers'], ['specific_customers', 'Specific customers']] },
  { key: 'customerIds', label: 'Customer IDs (comma separated)', type: 'tags' },
  { key: 'validFrom', label: 'Valid from', type: 'datetime' }, { key: 'validUntil', label: 'Valid until', type: 'datetime' },
  { key: 'usageLimit', label: 'Total uses allowed', type: 'number' }, { key: 'perUserLimit', label: 'Uses per customer', type: 'number' },
  { key: 'isActive', label: 'Active', type: 'checkbox' }, { key: 'internalDescription', label: 'Internal note', type: 'textarea' },
];

export default function Coupons() {
  const [usage, setUsage] = useState<any>(null);
  return (
    <>
      <Crud title="Coupons" endpoint="admin/coupons" fields={FIELDS} deleteLabel="Delete"
        filters={[{ key: 'q', label: 'Code or campaign' }, { key: 'status', label: 'Status', type: 'select', options: ['active', 'inactive'] }]}
        mapInitial={(r) => ({ ...r, isActive: r.isActive ?? true })}
        extraActions={[
          { label: 'Usage', onClick: async (r) => setUsage(await call(`admin/coupons/${r.id}/usage`)) },
          { label: 'Toggle', onClick: async (r, reload) => { await call(`admin/coupons/${r.id}/toggle`, { method: 'POST' }); reload(); } },
          { label: 'Duplicate', onClick: async (r, reload) => { const res = await call<{ message: string }>(`admin/coupons/${r.id}/duplicate`, { method: 'POST' }); alert(res.message); reload(); } },
        ]}
        columns={[
          { key: 'code', label: 'Code', render: (r) => <><strong>{r.code}</strong><div className="small muted">{r.campaignName}</div></> },
          { key: 'type', label: 'Discount', render: (r) => (r.type === 'percent' ? `${Number(r.amount)}%${r.maxDiscount ? ` (max ${inr(r.maxDiscount)})` : ''}` : r.type === 'fixed' ? inr(r.amount) : 'Free shipping') },
          { key: 'minPurchase', label: 'Min order', render: cell.money('minPurchase') },
          { key: 'uses', label: 'Uses', render: (r) => `${r.successfulUses ?? r.usageCount}${r.usageLimit ? ` / ${r.usageLimit}` : ''}` },
          { key: 'validUntil', label: 'Valid until', render: cell.date('validUntil') },
          { key: 'isActive', label: 'Active', render: cell.bool('isActive') },
        ]} />
      {usage && (
        <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && setUsage(null)}>
          <div className="modal">
            <div className="row between"><h2 style={{ margin: 0 }}>{usage.coupon.code} usage</h2><button className="btn small ghost" onClick={() => setUsage(null)}>✕</button></div>
            <p>{usage.summary.uses} orders · {inr(usage.summary.discountGiven)} discount given · {inr(usage.summary.revenue)} revenue</p>
            <table className="t"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Discount</th><th>Total</th></tr></thead>
              <tbody>{usage.rows.map((o: any) => <tr key={o.id}><td><a href={`/admin/orders/${o.id}`}><u>{o.orderNumber}</u></a></td><td>{o.user?.email ?? o.guestEmail}</td><td>{o.status}</td><td>{inr(o.discountAmount)}</td><td>{inr(o.totalAmount)}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}
    </>
  );
}
