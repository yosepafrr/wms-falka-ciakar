import { SearchX } from 'lucide-react';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import { StatusPage } from './StatusPage';

export function NotFoundPage() {
  return (
    <StatusPage
      icon={SearchX}
      title="Halaman tidak ditemukan"
      description="Periksa kembali alamat halaman atau kembali ke dasbor."
    >
      <Link className={buttonVariants()} to="/">
        Kembali ke dasbor
      </Link>
    </StatusPage>
  );
}
