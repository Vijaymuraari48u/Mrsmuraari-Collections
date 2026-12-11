'use client';
import { useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { ProductGrid, CardProduct } from './ProductCard';

const KEY = 'mm_recently_viewed';
const read = (): number[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []; } catch { return []; } };

/** Records a product view (kept on the device only, last 20). */
export function TrackView({ id }: { id: number }) {
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify([id, ...read().filter((x) => x !== id)].slice(0, 20))); }, [id]);
  return null;
}

export function RecentlyViewed({ exclude }: { exclude?: number }) {
  const [items, setItems] = useState<CardProduct[]>([]);
  useEffect(() => {
    const ids = read().filter((x) => x !== exclude).slice(0, 10);
    if (ids.length) call<CardProduct[]>('catalog/recently-viewed', { query: { ids: ids.join(',') } }).then(setItems).catch(() => {});
  }, [exclude]);
  if (!items.length) return null;
  return <section className="section"><h2>Recently viewed</h2><ProductGrid items={items} /></section>;
}
