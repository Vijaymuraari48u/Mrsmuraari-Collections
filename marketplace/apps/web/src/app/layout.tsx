import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SITE_URL } from '@/lib/config';
import { PageReady } from '@/components/PageReady';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'MrsMuraari Collections — Sarees, Kurtis & Ethnic Wear', template: '%s | MrsMuraari Collections' },
  description: 'Shop handpicked sarees, kurtis, lehengas and ethnic wear from MrsMuraari Collections and trusted sellers. Secure payments and pan-India delivery.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#240E4E' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}<PageReady /></body>
    </html>
  );
}
