'use client';
import { Suspense } from 'react';
import Link from 'next/link';
import { PortalLogin } from '@/components/portal/PortalLogin';
import { ForgotPassword } from '@/components/portal/ResetPassword';

export default function VendorLogin() {
  return (
    <Suspense>
      <PortalLogin title="Seller sign in" endpoint="vendor/auth/login" home="/vendor/dashboard">
        <p className="small">New to MrsMuraari? <Link href="/vendor/register"><u>Apply to sell</u></Link></p>
        <ForgotPassword endpoint="vendor/auth/forgot-password" placeholder="Seller email" />
      </PortalLogin>
    </Suspense>
  );
}
