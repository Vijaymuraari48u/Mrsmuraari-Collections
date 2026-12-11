'use client';
import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { TRACKING, trackPageView } from '@/lib/tracking';

/** Loads Facebook Pixel and the Google tag on shop pages only (never admin, seller or affiliate portals). See lib/tracking.ts. */
export function Analytics() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    // The base snippets record the first page view themselves; later client-side navigations are sent here.
    if (first.current) { first.current = false; return; }
    trackPageView(path);
  }, [path]);
  const { pixelId, googleTagId, debug } = TRACKING;
  if (!pixelId && !googleTagId) return null;
  return (
    <>
      {pixelId && (
        <Script id="fb-pixel" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`}</Script>
      )}
      {googleTagId && (
        <>
          <Script id="gtag-src" src={`https://www.googletagmanager.com/gtag/js?id=${googleTagId}`} strategy="afterInteractive" />
          <Script id="gtag-init" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());gtag('config','${googleTagId}'${debug ? ",{debug_mode:true}" : ''});`}</Script>
        </>
      )}
    </>
  );
}
