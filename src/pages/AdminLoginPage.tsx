import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { AlertCircle, ArrowLeft, Lock } from 'lucide-react';
import { BackendStatusBanner } from '../components/BackendStatusBanner';
import { BrandMark, SketchButton, SketchCard, WigglyUnderline } from '../components/SketchPrimitives';
import { toFriendlyErrorMessage } from '../lib/backend/errorUtils';
import { useAuthStore } from '../stores/authStore';

interface LoginFormValues {
  password: string;
}

export function AdminLoginPage() {
  const { adminUser, initialized, signIn } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [loginError, setLoginError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: string } | null)?.from || '/admin';

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<LoginFormValues>({
    defaultValues: { password: '' },
    mode: 'onSubmit',
  });

  useEffect(() => {
    document.title = 'Admin Login | BUZZR';
  }, []);

  if (initialized && adminUser?.role === 'admin') {
    return <Navigate to={from} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setLoginError(null);
    setSubmitting(true);
    try {
      await signIn(values.password);
      navigate(from, { replace: true });
    } catch (err) {
      setLoginError(toFriendlyErrorMessage(err, 'Incorrect password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <BackendStatusBanner />

      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" aria-label="BUZZR Home">
          <BrandMark compact />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Home</span>
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-16 pt-4">
        <SketchCard className="p-6 sm:p-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-soft-grey px-3 py-1 text-xs font-bold uppercase tracking-wider">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Organizer Access Only</span>
          </div>

          <h1 className="mt-4 text-3xl font-black tracking-tight text-ink">Admin Login</h1>
          <WigglyUnderline className="mt-1 w-32" />
          <p className="mt-3 text-sm text-muted">
            Enter the admin password to access the organizer dashboard.
          </p>

          {loginError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border-2 border-[#D85B54] bg-[#FCECEB] p-3.5 text-sm font-semibold text-[#7F1D1D]"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{loginError}</span>
            </div>
          )}

          <form
            onSubmit={handleSubmit(onSubmit, () => {
              setFocus('password');
            })}
            noValidate
            className="mt-6 space-y-5"
          >
            <div>
              <label htmlFor="admin-password" className="block text-sm font-bold text-ink">
                Password <span aria-hidden="true">*</span>
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                enterKeyHint="go"
                aria-invalid={errors.password ? 'true' : 'false'}
                aria-describedby={errors.password ? 'admin-password-error' : undefined}
                className="sketch-input mt-1.5"
                {...register('password', {
                  required: 'Enter the admin password.',
                })}
              />
              {errors.password && (
                <p
                  id="admin-password-error"
                  className="mt-1.5 flex items-center gap-1 text-xs font-bold text-[#991B1B]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.password.message}</span>
                </p>
              )}
            </div>

            <SketchButton
              type="submit"
              variant="primary"
              loading={submitting}
              className="w-full py-3.5 text-base"
            >
              Login
            </SketchButton>
          </form>
        </SketchCard>
      </main>
    </div>
  );
}
