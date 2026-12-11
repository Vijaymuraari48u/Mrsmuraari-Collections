export const inr = (n: number | string | null | undefined) =>
  `₹${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: Number(n ?? 0) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const pct = (mrp: number, price: number) => (mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0);
export const date = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const dateTime = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const label = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
export const statusTone = (s: string) => (/DELIVERED|PAID|COMPLETED|APPROVED|ACTIVE/i.test(s) ? 'ok' : /CANCEL|FAIL|RETURN|REFUND|REJECT/i.test(s) ? 'bad' : /PENDING/i.test(s) ? 'warn' : '');
