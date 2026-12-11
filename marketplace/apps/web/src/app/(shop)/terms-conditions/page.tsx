import { PolicyPage } from '@/components/PolicyPage';

export const revalidate = 300;
export const metadata = { title: 'Terms & Conditions', alternates: { canonical: '/terms-conditions' } };
export default function Page() { return <PolicyPage title="Terms & Conditions" settingKey="terms_conditions" />; }
