'use client';
import { useParams } from 'next/navigation';
import { call } from '@/lib/client';
import { ResetPassword } from '@/components/portal/ResetPassword';

export default function AdminReset() {
  const { token } = useParams<{ token: string }>();
  return <ResetPassword title="Reset admin password" loginHref="/admin/login" submit={(password) => call(`admin/auth/reset-password/${encodeURIComponent(decodeURIComponent(token))}`, { body: { password } })} />;
}
