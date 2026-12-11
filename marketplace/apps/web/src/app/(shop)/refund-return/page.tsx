import { PolicyPage } from '@/components/PolicyPage';

export const revalidate = 300;
export const metadata = { title: 'Refund & Return Policy', alternates: { canonical: '/refund-return' } };
export default function Page() { return <PolicyPage title="Refund & Return Policy" settingKey="refund_policy" fallbackFile="refund-policy.html" subtitle="Last Updated: November 2026 • Applicable for India Orders" />; }
