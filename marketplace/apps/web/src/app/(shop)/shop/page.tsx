import type { Metadata } from 'next';
import { Listing, ListingParams } from '@/components/Listing';

export async function generateMetadata({ searchParams }: { searchParams: Promise<ListingParams> }): Promise<Metadata> {
  const q = (await searchParams).q;
  return { title: q ? `Search: ${q}` : 'Shop all products', alternates: { canonical: '/shop' } };
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<ListingParams> }) {
  const params = await searchParams;
  return (
    <div className="section">
      <h1>{params.q ? `Results for “${params.q}”` : 'Shop all'}</h1>
      <Listing basePath="/shop" params={params} />
    </div>
  );
}
