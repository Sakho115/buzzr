import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { Loader2, Zap } from 'lucide-react';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-black tracking-tight text-ink">
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-2 border-ink bg-ink text-paper"
      >
        <Zap className="h-4 w-4 fill-current" />
      </span>
      <span className={compact ? 'text-xl' : 'text-2xl'}>BUZZR</span>
    </span>
  );
}

export function WigglyUnderline({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 12"
      className={`h-3 w-48 text-ink ${className}`}
      fill="none"
      preserveAspectRatio="none"
    >
      <path
        d="M2 7C22 2 42 11 62 6C82 1 102 10 122 6C142 2 162 11 182 6C198 2 210 8 218 5"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SketchCard({
  children,
  className = '',
  variant = 'elevated',
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  variant?: 'elevated' | 'flat' | 'muted';
}) {
  const variantClass =
    variant === 'flat'
      ? 'sketch-card-flat'
      : variant === 'muted'
        ? 'sketch-card-muted'
        : 'sketch-card';

  return (
    <div className={`${variantClass} ${className}`} {...rest}>
      {children}
    </div>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'success' | 'warning' | 'danger';

export function SketchButton({
  children,
  variant = 'primary',
  loading = false,
  disabled,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  const variantClasses: Record<ButtonVariant, string> = {
    primary: 'bg-ink text-paper hover:bg-neutral-800',
    secondary: 'bg-white text-ink hover:bg-soft-grey',
    success: 'bg-[#EBF6EF] text-ink border-ink hover:bg-[#D7EFE0]',
    warning: 'bg-[#FDF6E2] text-ink border-ink hover:bg-[#F9EAC1]',
    danger: 'bg-[#FCECEB] text-ink border-ink hover:bg-[#F7D7D5]',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`sketch-btn inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold tracking-wide sm:text-base ${variantClasses[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function StatusBadge({
  tone = 'neutral',
  children,
  icon,
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'ink';
  children: ReactNode;
  icon?: ReactNode;
}) {
  const toneClasses: Record<string, string> = {
    neutral: 'bg-soft-grey text-ink border-ink',
    success: 'bg-[#EBF6EF] text-[#14532D] border-[#4E9B70]',
    warning: 'bg-[#FDF6E2] text-ink border-[#E8B94D]',
    danger: 'bg-[#FCECEB] text-[#7F1D1D] border-[#D85B54]',
    ink: 'bg-ink text-paper border-ink',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border-2 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${toneClasses[tone]}`}
    >
      {icon}
      {children}
    </span>
  );
}
