import type { Metadata } from 'next';
import { LoginForm } from '../../../components/auth/login-form';

export const metadata: Metadata = {
  title: 'Accedi — HaruKaizen',
  description: 'Accedi al tuo diario personale di allenamento, nutrizione e progressi.',
};

export default function LoginPage() {
  return <LoginForm />;
}
