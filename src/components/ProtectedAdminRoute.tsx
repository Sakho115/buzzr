import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { SketchCard } from './SketchPrimitives';

export function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { adminUser, initialized, loading } = useAuthStore();
  const location = useLocation();

  if (!initialized || loading) {
    return (
      <main className="mx-auto flex min-h-[70dvh] max-w-md items-center justify-center px-4">
        <SketchCard className="flex items-center gap-3 p-6">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span className="font-bold">Verifying administrator session...</span>
        </SketchCard>
      </main>
    );
  }

  if (!adminUser || adminUser.role !== 'admin') {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}
