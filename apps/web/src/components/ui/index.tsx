import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "~/lib/utils";
import type { PaymentStatus } from "~/lib/types";

/* ---------- Button ---------- */
const button = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all disabled:pointer-events-none disabled:opacity-50 cursor-pointer whitespace-nowrap",
  {
    variants: {
      variant: {
        primary: "bg-gradient-to-r from-cyan via-violet to-magenta text-space-950 hover:brightness-110 hover:shadow-[0_0_24px_-4px_var(--color-violet)]",
        secondary: "border border-line bg-space-800/70 text-ink hover:border-violet/60 hover:bg-space-700",
        ghost: "text-muted hover:bg-space-800 hover:text-ink",
        danger: "border border-bad/50 bg-bad/10 text-bad hover:bg-bad/20",
        cyan: "border border-cyan/50 bg-cyan/10 text-cyan hover:bg-cyan/20 hover:shadow-[0_0_20px_-6px_var(--color-cyan)]",
      },
      size: { sm: "h-8 px-3 text-xs", md: "h-10 px-4", lg: "h-11 px-5 text-base" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(button({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Loader2 className="size-4 animate-spin" />}
    {children}
  </button>
));

/* ---------- Card ---------- */
export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn("glass rounded-2xl", className)} {...p} />;
export const CardHeader = ({ title, subtitle, right, icon }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; icon?: ReactNode }) => (
  <div className="border-line flex items-center gap-3 border-b px-5 py-4">
    {icon && <div className="bg-space-800 border-line grid size-9 place-items-center rounded-lg border text-cyan">{icon}</div>}
    <div className="min-w-0 flex-1">
      <div className="font-semibold tracking-tight">{title}</div>
      {subtitle && <div className="text-muted text-xs">{subtitle}</div>}
    </div>
    {right}
  </div>
);

/* ---------- Badge ---------- */
const badge = cva("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", {
  variants: {
    tone: {
      ok: "border-ok/40 bg-ok/10 text-ok",
      bad: "border-bad/40 bg-bad/10 text-bad",
      warn: "border-warn/40 bg-warn/10 text-warn",
      info: "border-cyan/40 bg-cyan/10 text-cyan",
      violet: "border-violet/40 bg-violet/10 text-[#b9a6ff]",
      magenta: "border-magenta/40 bg-magenta/10 text-magenta",
      muted: "border-line bg-space-800 text-muted",
    },
  },
  defaultVariants: { tone: "muted" },
});
export const Badge = ({ tone, className, children, dot }: VariantProps<typeof badge> & { className?: string; children: ReactNode; dot?: boolean }) => (
  <span className={cn(badge({ tone }), className)}>
    {dot && <span className="pulse-dot size-1.5 rounded-full bg-current" />}
    {children}
  </span>
);

export const statusTone: Record<string, VariantProps<typeof badge>["tone"]> = {
  INITIATED: "muted", SENT: "info", ACCEPTED: "ok", REJECTED: "bad", UNKNOWN: "warn", REVERSED: "violet",
  APPROVED: "ok", DECLINED: "bad", SUSPECT: "warn", OPEN: "warn", PENDING_APPROVAL: "info", RESOLVED: "ok",
};
export const StatusBadge = ({ status }: { status: PaymentStatus | string }) => (
  <Badge tone={statusTone[status] ?? "muted"} dot={status === "UNKNOWN" || status === "SENT" || status === "SUSPECT"}>{status.replace("_", " ")}</Badge>
);
export const RailBadge = ({ rail }: { rail: string }) => (
  <Badge tone={rail === "INSTANT" ? "magenta" : rail === "RTGS" ? "violet" : "info"}>{rail === "INSTANT" ? "Instant" : rail === "BATCH" ? "Batch" : rail}</Badge>
);

/* ---------- Form controls ---------- */
const control = "h-10 w-full rounded-lg border border-line bg-space-900/80 px-3 text-sm text-ink placeholder:text-dim outline-none transition focus:border-cyan/60 focus:ring-2 focus:ring-cyan/20";
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn(control, className)} {...p} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => <select ref={ref} className={cn(control, "appearance-none pr-8", className)} {...p} />);
export const Field = ({ label, error, hint, children, className }: { label: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string }) => (
  <label className={cn("flex flex-col gap-1.5", className)}>
    <span className="text-muted text-xs font-semibold tracking-wide uppercase">{label}</span>
    {children}
    {error ? <span className="text-bad text-xs">{error}</span> : hint ? <span className="text-dim text-xs">{hint}</span> : null}
  </label>
);

/* ---------- States ---------- */
export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn("text-cyan size-5 animate-spin", className)} />;
export const Loading = ({ label = "Loading" }: { label?: string }) => (
  <div className="text-muted flex items-center justify-center gap-3 py-16 text-sm"><Spinner /> {label}…</div>
);
export const Empty = ({ icon, title, body }: { icon?: ReactNode; title: string; body?: ReactNode }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
    {icon && <div className="text-dim mb-1">{icon}</div>}
    <div className="font-semibold">{title}</div>
    {body && <div className="text-muted max-w-md text-sm">{body}</div>}
  </div>
);
export const ErrorBox = ({ error }: { error: string }) => (
  <div className="border-bad/40 bg-bad/10 text-bad rounded-xl border px-4 py-3 text-sm">{error}</div>
);
export const Mono = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn("font-mono text-[0.85em]", className)}>{children}</span>;

export const PageHeader = ({ eyebrow, title, subtitle, right }: { eyebrow: string; title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-end gap-4">
    <div className="min-w-0 flex-1">
      <div className="text-cyan mb-2 flex items-center gap-3 font-mono text-xs font-semibold tracking-[0.25em] uppercase">
        <span className="h-0.5 w-8 rounded bg-gradient-to-r from-cyan to-magenta" />{eyebrow}
      </div>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="text-muted mt-1.5 max-w-3xl text-sm">{subtitle}</p>}
    </div>
    {right}
  </div>
);
