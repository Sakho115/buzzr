import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';
import { ProtectedAdminRoute } from '../../src/components/ProtectedAdminRoute';
import { AdminLoginPage } from '../../src/pages/AdminLoginPage';
import { JoinRoomPage } from '../../src/pages/JoinRoomPage';
import { LandingPage } from '../../src/pages/LandingPage';
import { useAuthStore } from '../../src/stores/authStore';

describe('UI Components & Routing Guards', () => {
  it('renders LandingPage with required hero content and CTAs', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'BUZZR' })).toBeInTheDocument();
    expect(screen.getByText('Think Fast. Solve Smart. Buzz First.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /JOIN A ROOM/i })).toHaveAttribute('href', '/join');
    expect(screen.getByRole('link', { name: /ADMIN LOGIN/i })).toHaveAttribute(
      'href',
      '/admin/login',
    );
  });

  it('rejects empty inputs on JoinRoomPage with accessible field error messages', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/join']}>
        <Routes>
          <Route path="/join" element={<JoinRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /ENTER EVENT ROOM/i }));

    await waitFor(() => {
      expect(screen.getByText(/Enter the event room code/i)).toBeInTheDocument();
      expect(screen.getByText(/Enter your name/i)).toBeInTheDocument();
      expect(screen.getByText(/Enter your team name/i)).toBeInTheDocument();
    });
  });

  it('redirects unauthenticated users away from protected admin routes', () => {
    useAuthStore.setState({ adminUser: null, initialized: true, loading: false });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedAdminRoute>
                <div>Secret Admin Panel</div>
              </ProtectedAdminRoute>
            }
          />
          <Route path="/admin/login" element={<div>Admin Login Screen</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('Secret Admin Panel')).not.toBeInTheDocument();
    expect(screen.getByText('Admin Login Screen')).toBeInTheDocument();
  });

  it('renders ConfirmDialog and invokes confirm/cancel handlers properly', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Delete Test Room?"
        description="Permanent action."
        confirmLabel="Delete"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Delete Test Room?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders single-password AdminLoginPage, shows error on wrong password, and redirects on Paelc@sakho2026', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({ adminUser: null, initialized: true, loading: false });

    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<div>Admin Dashboard Reached</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/username/i)).not.toBeInTheDocument();

    const passwordInput = screen.getByLabelText(/Password/i);
    const loginButton = screen.getByRole('button', { name: /^Login$/i });

    await user.type(passwordInput, 'wrong-pass');
    await user.click(loginButton);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Incorrect password/i);
    });

    await user.clear(passwordInput);
    await user.type(passwordInput, 'Paelc@sakho2026');
    await user.click(loginButton);

    await waitFor(() => {
      expect(screen.getByText('Admin Dashboard Reached')).toBeInTheDocument();
    });
  });
});
