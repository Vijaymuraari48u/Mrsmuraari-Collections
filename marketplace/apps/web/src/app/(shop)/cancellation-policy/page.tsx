import { PolicyPage } from '@/components/PolicyPage';

export const revalidate = 300;
export const metadata = { title: 'Cancellation Policy', alternates: { canonical: '/cancellation-policy' } };
export default function Page() { return <PolicyPage title="Cancellation Policy" settingKey="cancellation_policy" />; }
