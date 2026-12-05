import type { Metadata } from 'next';
import { RegisterForm } from '../../../components/auth/register-form';

export const metadata: Metadata = {
  title: 'Registrati — HaruKaizen',
  description: 'Crea il tuo profilo personale su HaruKaizen e inizia il tuo percorso.',
};

export default function RegisterPage() {
  return <RegisterForm />;
}
