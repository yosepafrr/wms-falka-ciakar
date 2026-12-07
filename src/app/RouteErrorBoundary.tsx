import { useEffect } from 'react';
import { CircleAlert } from 'lucide-react';
import { Link, useRouteError } from 'react-router';
import { Button, buttonVariants } from '@/components/ui/button';
import { StatusPage } from './StatusPage';

export function RouteErrorBoundary() {
  const error = useRouteError();

  useEffect(() => {
    console.error('Route failed to load or render.', error);
  }, [error]);

  return (
    <StatusPage
      icon={CircleAlert}
      title="Halaman gagal dimuat"
      description="Muat ulang halaman untuk mencoba kembali."
    >
      <Button type="button" onClick={() => window.location.reload()}>
        Muat ulang
      </Button>
      <Link className={buttonVariants({ variant: 'outline' })} to="/">
        Ke dasbor
      </Link>
    </StatusPage>
  );
}
