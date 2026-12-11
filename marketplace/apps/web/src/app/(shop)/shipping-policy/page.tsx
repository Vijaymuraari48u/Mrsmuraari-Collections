import { PolicyPage } from '@/components/PolicyPage';

export const revalidate = 300;
export const metadata = { title: 'Shipping Policy', alternates: { canonical: '/shipping-policy' } };
export default function Page() { return <PolicyPage title="Shipping Policy" settingKey="shipping_policy" />; }
