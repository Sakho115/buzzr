import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { ProtectedAdminRoute } from './components/ProtectedAdminRoute';
import { SketchButton, SketchCard } from './components/SketchPrimitives';
import { JoinRoomPage } from './pages/JoinRoomPage';
import { LandingPage } from './pages/LandingPage';
import { ParticipantRoomPage } from './pages/ParticipantRoomPage';
import { useAuthStore } from './stores/authStore';

// Code-split admin and host views so mobile participant bundle stays ultra-light
const AdminLoginPage = lazy(() =>
  import('./pages/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const CreateRoomPage = lazy(() =>
  import('./pages/CreateRoomPage').then((m) => ({ default: m.CreateRoomPage })),
);
const AdminRoomDetailPage = lazy(() =>
  import('./pages/AdminRoomDetailPage').then((m) => ({ default: m.AdminRoomDetailPage })),
);
const HostDashboardPage = lazy(() =>
  import('./pages/HostDashboardPage').then((m) => ({ default: m.HostDashboardPage })),
);

function RouteLoadingFallback() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-4">
      <SketchCard className="p-6 font-bold">Loading...</SketchCard>
    </main>
  );
}

function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center px-4">
      <SketchCard className="w-full p-6 text-center">
        <h1 className="text-3xl font-black text-ink">404</h1>
        <p className="mt-2 text-sm text-muted">That page does not exist.</p>
        <div className="mt-5 flex justify-center gap-3">
          <Link to="/">
            <SketchButton>Go Home</SketchButton>
          </Link>
          <Link to="/join">
            <SketchButton variant="secondary">Join Room</SketchButton>
          </Link>
        </div>
      </SketchCard>
    </main>
  );
}

export function AppRoutes() {
  const initAuth = useAuthStore((s) => s.initAuth);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/join" element={<JoinRoomPage />} />
        <Route path="/room/:roomCode" element={<ParticipantRoomPage />} />

        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route
          path="/admin"
          element={
            <ProtectedAdminRoute>
              <AdminDashboardPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/rooms/create"
          element={
            <ProtectedAdminRoute>
              <CreateRoomPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/rooms/:roomId"
          element={
            <ProtectedAdminRoute>
              <AdminRoomDetailPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/host/:roomCode"
          element={
            <ProtectedAdminRoute>
              <HostDashboardPage />
            </ProtectedAdminRoute>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
