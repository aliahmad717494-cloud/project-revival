// @ts-nocheck
/**
 * Agent A — Premium UI primitives (23 Nov 2026, JSS UI/UX transformation).
 *
 * The ONE shared set of form / button / card / feedback primitives for
 * the whole app. Other agents' components should use these instead of
 * bare HTML or one-off inline styles, so every form and button looks
 * and behaves the same in all 7 themes.
 *
 * Import paths (identical in the main project and the Lovable package):
 *   import { PremiumCard, TextField, TextArea, Select,
 *     PrimaryButton, SecondaryButton, DestructiveButton, IconButton,
 *     Toggle, SegmentedControl, Modal, Drawer, Skeleton, EmptyState,
 *     SectionHeader, StatusPill, StatCard } from './_shared/premium-ui';
 *
 * Presentation only: no data fetching, no logic changes, no new
 * dependencies. Radii (8/12/16/pill), spacing (4–32) and motion
 * (180/500/800ms, easeOut cubic-bezier(0.22,1,0.36,1)) come from the
 * existing design tokens (design-tokens.ts / MOTION). All colours are
 * theme CSS vars, so every primitive works in all 7 themes. Touch
 * targets are 44px minimum; motion is killed under
 * prefers-reduced-motion (see premium-ui.css).
 */
import './premium-ui.css';
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
} from 'react';

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

export function PremiumCard({
  children,
  className = '',
  style,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  labelledBy?: string;
}) {
  return (
    <div className={`premium-card${className ? ` ${className}` : ''}`} style={style} aria-labelledby={labelledBy}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Form fields                                                         */
/* ------------------------------------------------------------------ */

interface FieldShellProps {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

function FieldShell({ label, htmlFor, hint, error, children }: FieldShellProps) {
  return (
    <label className={`premium-field${error ? ' premium-field-error' : ''}`} htmlFor={htmlFor}>
      <span className="premium-field-label">{label}</span>
      {children}
      {error ? (
        <span className="premium-field-message premium-field-error-text" role="alert">{error}</span>
      ) : hint ? (
        <span className="premium-field-message">{hint}</span>
      ) : null}
    </label>
  );
}

export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label: string;
  id: string;
  hint?: string;
  error?: string;
};

export function TextField({ label, id, hint, error, ...inputProps }: TextFieldProps) {
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      <input id={id} className="premium-input" aria-invalid={error ? true : undefined} {...inputProps} />
    </FieldShell>
  );
}

export type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  label: string;
  id: string;
  hint?: string;
  error?: string;
};

export function TextArea({ label, id, hint, error, ...props }: TextAreaProps) {
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      <textarea id={id} className="premium-input premium-textarea" aria-invalid={error ? true : undefined} {...props} />
    </FieldShell>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'children'> & {
  label?: string;
  id: string;
  options: readonly SelectOption[];
  hint?: string;
  error?: string;
};

/**
 * Styled native <select> — same options, values and handlers as a raw
 * select, with the premium focus ring and chevron. `label` is optional
 * so header controls can pass an aria-label instead.
 */
export function Select({ label, id, options, hint, error, ...selectProps }: SelectProps) {
  const control = (
    <span className="premium-select-wrap">
      <select
        id={id}
        className="premium-input premium-select"
        aria-invalid={error ? true : undefined}
        {...selectProps}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg className="premium-select-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
  if (!label) return <>{control}</>;
  return (
    <FieldShell label={label} htmlFor={id} hint={hint} error={error}>
      {control}
    </FieldShell>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode };

export function PrimaryButton({ children, className = '', ...props }: ButtonProps) {
  return (
    <button type="button" className={`premium-btn premium-btn-primary${className ? ` ${className}` : ''}`} {...props}>
      {children}
    </button>
  );
}

export function SecondaryButton({ children, className = '', ...props }: ButtonProps) {
  return (
    <button type="button" className={`premium-btn premium-btn-secondary${className ? ` ${className}` : ''}`} {...props}>
      {children}
    </button>
  );
}

export function DestructiveButton({ children, className = '', ...props }: ButtonProps) {
  return (
    <button type="button" className={`premium-btn premium-btn-destructive${className ? ` ${className}` : ''}`} {...props}>
      {children}
    </button>
  );
}

export function IconButton({ children, className = '', label, ...props }: ButtonProps & { label: string }) {
  return (
    <button
      type="button"
      className={`premium-btn premium-btn-icon${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Toggle (animated switch) + segmented control                       */
/* ------------------------------------------------------------------ */

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`premium-toggle${checked ? ' premium-toggle-on' : ''}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="premium-toggle-knob" />
    </button>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="premium-segmented" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`premium-segmented-option${o.value === value ? ' premium-segmented-active' : ''}`}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal + Drawer                                                      */
/* ------------------------------------------------------------------ */

function useEscapeAndLock(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEscapeAndLock(open, onClose);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open ]);
  if (!open) return null;
  return (
    <div className="premium-modal-overlay" onClick={onClose}>
      <div
        className="premium-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="premium-modal-head">
          <strong>{title}</strong>
          <button type="button" ref={closeRef} className="premium-btn premium-btn-icon" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="premium-modal-body">{children}</div>
        {footer ? <div className="premium-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEscapeAndLock(open, onClose);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open ]);
  if (!open) return null;
  return (
    <>
      <div className="premium-drawer-overlay" onClick={onClose} aria-hidden="true" />
      <aside className="premium-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="premium-modal-head">
          <strong>{title}</strong>
          <button type="button" ref={closeRef} className="premium-btn premium-btn-icon" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="premium-drawer-body">{children}</div>
      </aside>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Feedback: skeleton, empty state, section header, status pill, stat */
/* ------------------------------------------------------------------ */

export function Skeleton({ width, height = 16, label = 'Loading' }: { width?: string | number; height?: string | number; label?: string }) {
  return (
    <span
      className="premium-skeleton"
      role="status"
      aria-label={label}
      style={{ width: width ?? '100%', height }}
    />
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="premium-empty" role="status">
      <strong>{title}</strong>
      {body ? <p>{body}</p> : null}
      {action ? <div className="premium-empty-action">{action}</div> : null}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="premium-section-header">
      <div>
        <h2 className="premium-section-title">{title}</h2>
        {subtitle ? <p className="premium-section-subtitle">{subtitle}</p> : null}
      </div>
      {action ? <div className="premium-section-action">{action}</div> : null}
    </div>
  );
}

export type StatusTone = 'success' | 'warning' | 'error' | 'idle';

export function StatusPill({
  tone,
  children,
  onClick,
}: {
  tone: StatusTone;
  children: ReactNode;
  onClick?: () => void;
}) {
  const className = `premium-status-pill premium-status-${tone}`;
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick}>
        <span className="premium-status-dot" aria-hidden="true" />
        {children}
      </button>
    );
  }
  return (
    <span className={className} role="status">
      <span className="premium-status-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="premium-card premium-stat-card">
      <span className="premium-stat-label">{label}</span>
      <strong className="premium-stat-value">{value}</strong>
      {hint ? <span className="premium-stat-hint">{hint}</span> : null}
    </div>
  );
}
