import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { Page } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { api } from '@/services/api';

/** Target of QR tags (/t/ARB-000123): resolves the code and opens the tree. */
export default function TagRedirect() {
  const code = (useParams().code ?? '').toUpperCase();
  const { data, error, isLoading } = useQuery({
    queryKey: ['tree-code', code],
    queryFn: () => api.get<{ id: number }>(`/api/trees/code/${encodeURIComponent(code)}`),
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error ?? new Error(`No tree with code ${code}`)} /></Page>;
  return <Navigate to={`/trees/${data.id}`} replace />;
}
