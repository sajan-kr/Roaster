import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export const PALETTE = {
  navy: '#17243A',
  navyHover: '#1E2F4A',
  yellow: '#F4BC36',
  yellowHover: '#E0A822',
  teal: '#168C83',
  workspace: '#F4F6F9',
  white: '#FFFFFF',
  textPrimary: '#202B3C',
  textSecondary: '#697586',
  border: '#E3E8EF',
  warning: '#D99A20',
  error: '#D9534F',
} as const;

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E3E8EF] pb-4">
    <div className="min-w-0">
      <h1 className="text-xl font-bold tracking-tight text-[#17243A] sm:text-2xl">{title}</h1>
      {description && <p className="mt-1 text-sm text-[#697586]">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
  </div>
);

export const EmptyState: React.FC<{
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E3E8EF] bg-white px-6 py-12 text-center">
    {Icon && (
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#F4F6F9] text-[#697586]">
        <Icon className="h-5 w-5" />
      </div>
    )}
    <h3 className="text-sm font-semibold text-[#17243A]">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-[#697586] leading-relaxed">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17243A]/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl border border-[#E3E8EF] bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {variant === 'danger' ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D9534F]" />
            ) : (
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#168C83]" />
            )}
            <div>
              <h3 className="text-sm font-bold text-[#17243A]">{title}</h3>
              <p className="mt-1 text-xs text-[#697586] leading-relaxed">{message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded p-1 text-[#697586] hover:bg-[#F4F6F9] hover:text-[#17243A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-[#E3E8EF] bg-white px-4 py-2 text-xs font-semibold text-[#202B3C] hover:bg-[#F4F6F9] disabled:opacity-50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
              variant === 'danger'
                ? 'bg-[#D9534F] text-white hover:bg-[#C03F3B]'
                : 'bg-[#F4BC36] text-[#17243A] hover:bg-[#E0A822]'
            }`}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const InlineStatusText: React.FC<{
  tone: 'teal' | 'warning' | 'error' | 'navy' | 'muted';
  label: string;
  showIcon?: boolean;
}> = ({ tone, label, showIcon = false }) => {
  const colorClass =
    tone === 'teal'
      ? 'text-[#168C83]'
      : tone === 'warning'
      ? 'text-[#B57B10]'
      : tone === 'error'
      ? 'text-[#D9534F]'
      : tone === 'navy'
      ? 'text-[#17243A]'
      : 'text-[#697586]';

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${colorClass}`}>
      {showIcon && tone === 'teal' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
      {showIcon && (tone === 'warning' || tone === 'error') && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
      <span>{label}</span>
    </span>
  );
};

export function getRosterStatusTone(status: string): 'teal' | 'warning' | 'navy' | 'muted' {
  if (status === 'approved') return 'teal';
  if (status === 'locked') return 'navy';
  if (status === 'draft') return 'warning';
  return 'muted';
}
