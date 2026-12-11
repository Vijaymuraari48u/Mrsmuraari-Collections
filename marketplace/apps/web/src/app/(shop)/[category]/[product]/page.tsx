import { ProductView, loadProduct, productMetadata } from '@/components/ProductView';

/** Legacy canonical product URL: /{category-slug}/{product-slug}. Static routes always take precedence. */
type P = { params: Promise<{ category: string; product: string }> };
export async function generateMetadata({ params }: P) { return productMetadata(await loadProduct((await params).product)); }
export default async function Page({ params }: P) { const { category, product } = await params; return <ProductView slug={product} legacyPath={`/${category}/${product}`} />; }
