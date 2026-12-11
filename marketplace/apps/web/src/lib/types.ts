export interface CartItem {
  itemId: number; offerId: number; productId: number; name: string; slug: string; categorySlug: string | null; image: string | null; size: string | null; color: string | null;
  sku: string; unitPrice: number; mrp: number; quantity: number; lineTotal: number; available: number; sellerName: string; outOfStock: boolean;
}
export interface Pricing {
  subtotal: number; shipping: number; shippingBeforeDiscount: number; shippingDiscount: number; freeShippingThreshold: number; taxPercent: number; tax: number;
  discount: number; grandTotal: number; coupon: { code: string; type: string; amount: number } | null; couponRemoved?: boolean; couponMessage?: string | null;
}
export interface Cart { token: string; items: CartItem[]; pricing: Pricing; affiliateCode: string | null }
export interface Address {
  id: number; label: string | null; firstName: string | null; lastName: string | null; recipientName: string | null; company: string | null; addressLine: string | null;
  addressLine2: string | null; landmark: string | null; city: string | null; state: string | null; country: string | null; pincode: string | null; phone: string | null; isDefault: boolean;
}

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

export const productHref = (i: { slug: string; categorySlug?: string | null }) => (i.categorySlug ? `/${i.categorySlug}/${i.slug}` : `/product/${i.slug}`);
