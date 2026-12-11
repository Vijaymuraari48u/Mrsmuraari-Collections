import { notFound } from 'next/navigation';
import { ProductView, loadProduct, productMetadata } from '@/components/ProductView';

// Serves both legacy product URL shapes: /product/<slug> and /product/<category>/<slug>.
type P = { params: Promise<{ parts: string[] }> };
const slugOf = (parts: string[]) => (parts.length === 1 || parts.length === 2 ? parts[parts.length - 1] : null);

export async function generateMetadata({ params }: P) {
  const slug = slugOf((await params).parts);
  return slug ? productMetadata(await loadProduct(slug)) : {};
}
export default async function Page({ params }: P) {
  const { parts } = await params;
  const slug = slugOf(parts);
  if (!slug) notFound();
  return <ProductView slug={slug} legacyPath={`/product/${parts.join('/')}`} />;
}
