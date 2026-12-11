import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Assistant } from '@/components/Assistant';
import { ReviewPopup } from '@/components/ReviewPopup';
import { Analytics } from '@/components/Analytics';
import { session } from '@/lib/server-api';

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const signedIn = await session('customer');
  return (
    <>
      <Header />
      <main className="container" style={{ minHeight: '60vh' }}>{children}</main>
      <Footer />
      <Assistant />
      {signedIn && <ReviewPopup />}
      <Analytics />
    </>
  );
}
