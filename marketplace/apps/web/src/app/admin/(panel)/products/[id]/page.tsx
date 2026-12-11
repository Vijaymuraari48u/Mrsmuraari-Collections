'use client';
import { useParams } from 'next/navigation';
import { ProductEditor, EditorConfig } from '@/components/admin/ProductEditor';

const CFG: EditorConfig = {
  portal: 'admin', load: (id) => `admin/catalog/products/${id}`, create: 'admin/catalog/products', update: (id) => `admin/catalog/products/${id}`,
  upload: 'admin/catalog/upload', categories: 'admin/catalog/categories', brands: 'admin/catalog/brands', listHref: '/admin/products',
  itemHref: (id) => `/admin/products/${id}`, admin: true, sellerType: 'FIRST_PARTY',
};
export default function Page() { const { id } = useParams<{ id: string }>(); return <ProductEditor id={id} cfg={CFG} />; }
