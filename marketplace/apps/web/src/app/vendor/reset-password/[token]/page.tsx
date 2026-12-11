'use client';
import { useParams } from 'next/navigation';
import { call } from '@/lib/client';
import { ResetPassword } from '@/components/portal/ResetPassword';

export default function VendorReset() {
  const { token } = useParams<{ token: string }>();
  return <ResetPassword title="Reset seller password" loginHref="/vendor/login" submit={(password) => call('vendor/auth/reset-password', { body: { token: decodeURIComponent(token), password } })} />;
}
