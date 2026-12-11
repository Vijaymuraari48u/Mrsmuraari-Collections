import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { SettingsService } from '../../common/settings.service';
import { D } from '../../common/money';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const inr = (v: unknown) => `₹${D(v as any).toFixed(2)}`;

/** Printable HTML tax invoice (browser "Save as PDF" replaces the legacy Dompdf output). */
@Injectable()
export class InvoiceService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  async html(orderId: number): Promise<string> {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, user: true, groups: { include: { vendor: true } } } });
    const s = o.shipping as Record<string, string>;
    const seller = {
      name: (await this.settings.get('business_name', 'MrsMuraari Collections', o.storeId)) ?? '',
      gstin: (await this.settings.get('business_gstin', '', o.storeId)) ?? '',
      address: (await this.settings.get('business_address', '', o.storeId)) ?? '',
    };
    const rows = o.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.productName)}${i.size ? ` · ${esc(i.size)}` : ''}${i.color ? ` · ${esc(i.color)}` : ''}<br><small>${esc(i.sku)}</small></td>
      <td>${i.quantity}</td><td>${inr(i.unitPrice)}</td><td>${i.gstRate ? `${D(i.gstRate).toFixed(0)}%` : '-'}</td><td style="text-align:right">${inr(i.lineTotal)}</td></tr>`).join('');
    const vendorNote = o.groups.filter((g) => g.vendor).map((g) => `Items sold by ${esc(g.vendor!.displayName)}${g.vendor!.gstin ? ` (GSTIN ${esc(g.vendor!.gstin)})` : ''}`).join('<br>');
    return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(o.orderNumber)}</title>
<style>body{font-family:Arial,sans-serif;color:#222;max-width:800px;margin:24px auto;padding:0 16px}table{width:100%;border-collapse:collapse}
th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left;font-size:13px}.tot td{border:none}h1{color:#240E4E;margin:0}@media print{button{display:none}}</style></head>
<body><button onclick="print()">Print / Save as PDF</button>
<table><tr><td><h1>${esc(seller.name)}</h1><div>${esc(seller.address)}</div>${seller.gstin ? `<div>GSTIN: ${esc(seller.gstin)}</div>` : ''}</td>
<td style="text-align:right"><h2>TAX INVOICE</h2><div>Invoice #: ${esc(o.orderNumber)}</div><div>Date: ${o.createdAt.toLocaleDateString('en-IN')}</div>
<div>Payment: ${esc(o.paymentMethod.toUpperCase())} (${esc(o.paymentStatus)})</div></td></tr></table>
<h3>Ship to</h3><div>${esc(s.name)}<br>${esc(s.addressLine)} ${esc(s.addressLine2 ?? '')}<br>${esc(s.landmark ?? '')}<br>${esc(s.city)}, ${esc(s.state)} - ${esc(s.pincode)}<br>Phone: ${esc(s.phone)}</div>
<table style="margin-top:16px"><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Price</th><th>GST</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table class="tot" style="width:320px;margin-left:auto;margin-top:12px">
<tr><td>Subtotal</td><td style="text-align:right">${inr(o.subtotal)}</td></tr>
${D(o.discountAmount).greaterThan(0) ? `<tr><td>Discount${o.couponCode ? ` (${esc(o.couponCode)})` : ''}</td><td style="text-align:right">-${inr(o.discountAmount)}</td></tr>` : ''}
<tr><td>Shipping</td><td style="text-align:right">${inr(o.shippingAmount)}</td></tr>
${D(o.taxAmount).greaterThan(0) ? `<tr><td>Tax</td><td style="text-align:right">${inr(o.taxAmount)}</td></tr>` : ''}
<tr><td><b>Total</b></td><td style="text-align:right"><b>${inr(o.totalAmount)}</b></td></tr></table>
<p style="font-size:12px;color:#666">${vendorNote}</p><p style="font-size:12px;color:#666">This is a computer-generated invoice.</p></body></html>`;
  }
}
