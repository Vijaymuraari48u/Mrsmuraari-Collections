'use client';
import { useParams } from 'next/navigation';
import { ProductEditor, EditorConfig } from '@/components/admin/ProductEditor';

const CFG: EditorConfig = {
  portal: 'vendor', load: (id) => `vendor/products/${id}`, create: 'vendor/products', update: (id) => `vendor/products/${id}`,
  upload: 'vendor/upload', categories: 'catalog/categories', listHref: '/vendor/products', itemHref: (id) => `/vendor/products/${id}`, sellerType: 'VENDOR',
};
export default function Page() { const { id } = useParams<{ id: string }>(); return <ProductEditor id={id} cfg={CFG} />; }
