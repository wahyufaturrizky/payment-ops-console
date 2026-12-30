import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import { Activity, AlertTriangle, ArrowRight, Banknote, Clock, CreditCard, Gauge, Radio, Scale, Wallet } from "lucide-react";
import { format } from "date-fns";
import { api } from "~/lib/api";
import { cn, compactMoney, money, time, ago } from "~/lib/utils";
import { Card, CardHeader, Loading, ErrorBox, PageHeader, StatusBadge, Mono, Button } from "~/components/ui";
import type { ReactNode } from "react";

/* Validated (dataviz validator, dark surface #0c0f26) – stack order matters: accepted · pending · failed */
const SERIES = [
  { key: "accepted", label: "Accepted", color: "#1fae78" },
  { key: "pending", label: "Pending / unknown", color: "#c9851f" },
  { key: "failed", label: "Rejected / reversed", color: "#e0485f" },
] as const;
const SURFACE = "#0c0f26";
const AXIS = { stroke: "#6b7399", fontSize: 11, tickLine: false, axisLine: false } as const;

function Kpi({ icon, label, value, sub, tone, to }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" | "bad" | "ok"; to?: string }) {
  const body = (
    <Card className={cn("group relative h-full overflow-hidden p-5 transition hover:-translate-y-0.5", tone === "warn" && "border-warn/40", tone === "bad" && "border-bad/40")}>
      <div className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-violet/10 blur-2xl transition group-hover:bg-cyan/20" />
      <div className="text-muted flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">{icon}{label}</div>
      <div className="mt-3 text-3xl font-bold tracking-tight">{value}</div>
      {sub && <div className="text-muted mt-1 text-xs">{sub}</div>}
      {to && <ArrowRight className="text-dim absolute right-4 bottom-4 size-4 transition group-hover:translate-x-1 group-hover:text-cyan" />}
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function ChartTooltip({ active, payload, label }: TooltipProps<number, string> & { payload?: { dataKey: string; value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((a, p) => a + (p.value || 0), 0);
  return (
    <div className="glass rounded-lg px-3 py-2 text-xs">
      <div className="mb-1 font-semibold">{label}</div>
      {SERIES.map((s) => {
        const v = payload.find((p) => p.dataKey === s.key)?.value ?? 0;
        return (
          <div key={s.key} className="flex items-center gap-2">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
            <span className="text-muted flex-1">{s.label}</span>
            <span className="font-mono text-ink">{v}</span>
          </div>
        );
      })}
      <div className="border-line text-muted mt-1 border-t pt-1">Total <span className="font-mono text-ink">{total}</span></div>
    </div>
  );
}

const Legend = () => (
  <div className="flex flex-wrap gap-4 text-xs">
    {SERIES.map((s) => (
      <span key={s.key} className="text-muted flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}</span>
    ))}
  </div>
);

/** Stacked bars: 2px surface gap between segments, 4px rounding on the top segment only. */
const stackBars = (barSize: number) =>
  SERIES.map((s, i) => (
    <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke={SURFACE} strokeWidth={2} barSize={barSize}
      radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
  ));

export default function Dashboard() {
  const summary = useQuery({ queryKey: ["summary"], queryFn: api.summary, refetchInterval: 20000 });
  const events = useQuery({ queryKey: ["events"], queryFn: () => api.events(25) });

  if (summary.isLoading) return <Loading label="Loading operations overview" />;
  if (summary.error || !summary.data) return <ErrorBox error="Cannot reach the Payment Hub API. Is the backend running on :4000?" />;
  const s = summary.data;
  const p = s.payments;

  // Fill all 24 hourly buckets so empty hours show as gaps on an honest time axis
  const byHour = new Map(p.hourly.map((h) => [new Date(h.hour).getTime(), h]));
  const nowHour = new Date(); nowHour.setMinutes(0, 0, 0);
  const hourly = Array.from({ length: 24 }, (_, i) => {
    const t = nowHour.getTime() - (23 - i) * 3600_000;
    const h = byHour.get(t);
    return { label: format(new Date(t), "HH:mm"), accepted: h?.accepted ?? 0, pending: h?.pending ?? 0, failed: h?.failed ?? 0 };
  });
  const rails = p.byRail.map((r) => ({
    label: r.rail === "INSTANT" ? "Instant" : r.rail === "BATCH" ? "Batch" : r.rail,
    accepted: r.ACCEPTED ?? 0,
    pending: (r.UNKNOWN ?? 0) + (r.SENT ?? 0) + (r.INITIATED ?? 0),
    failed: (r.REJECTED ?? 0) + (r.REVERSED ?? 0),
  }));

  return (
    <>
      <PageHeader eyebrow="Operations · last 24h" title={<>Payments <span className="grad-text">mission control</span></>}
        subtitle="Real-time view of the payment hub: rails, exceptions that need a human, suspense and reconciliation." />

      {p.byStatus.UNKNOWN > 0 && (
        <Card className="border-warn/50 bg-warn/5 mb-6 flex flex-wrap items-center gap-4 px-5 py-4">
          <AlertTriangle className="text-warn size-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{p.byStatus.UNKNOWN} payment{p.byStatus.UNKNOWN > 1 ? "s" : ""} in UNKNOWN status: customer debited, outcome not confirmed</div>
            <div className="text-muted text-sm">Do not resend. Run a status enquiry (pacs.028) on each.{p.oldestUnknown && <> Oldest: <Mono>{p.oldestUnknown.endToEndId}</Mono> · {ago(p.oldestUnknown.createdAt)}</>}</div>
          </div>
          <Link to="/payments?status=UNKNOWN"><Button variant="cyan">Investigate <ArrowRight className="size-4" /></Button></Link>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi icon={<Gauge className="size-4" />} label="Success rate" value={p.successRate == null ? "—" : `${p.successRate}%`} sub={`${p.byStatus.ACCEPTED} accepted of ${p.total} payments`} tone={p.successRate != null && p.successRate < 90 ? "warn" : "ok"} />
        <Kpi icon={<Banknote className="size-4" />} label="Accepted volume" value={compactMoney(p.acceptedVolume)} sub={money(p.acceptedVolume)} />
        <Kpi icon={<Clock className="size-4" />} label="Latency p50 / p95" value={<>{(p.latencyMs.p50 / 1000).toFixed(1)}s <span className="text-muted text-xl">/ {(p.latencyMs.p95 / 1000).toFixed(1)}s</span></>} sub="Real-time rails, send → pacs.002" />
        <Kpi icon={<Activity className="size-4" />} label="Unknown status" value={p.byStatus.UNKNOWN} sub="Awaiting status enquiry" tone={p.byStatus.UNKNOWN ? "warn" : undefined} to="/payments?status=UNKNOWN" />
        <Kpi icon={<Wallet className="size-4" />} label="Suspense GL" value={compactMoney(s.suspenseBalance)} sub="Funds in flight / unresolved" tone={Number(s.suspenseBalance) > 0 ? "warn" : undefined} />
        <Kpi icon={<Scale className="size-4" />} label="Recon breaks" value={s.recon.openBreaks} sub={`${s.recon.pendingApproval} pending checker approval`} tone={s.recon.openBreaks ? "bad" : undefined} to="/recon" />
        <Kpi icon={<CreditCard className="size-4" />} label="ATM suspect" value={s.atm.SUSPECT} sub={`${s.atm.APPROVED} approved · ${s.atm.REVERSED} reversed · ${s.atm.DECLINED} declined`} tone={s.atm.SUSPECT ? "warn" : undefined} to="/atm" />
        <Kpi icon={<Radio className="size-4" />} label="In flight" value={p.byStatus.SENT} sub="SENT, waiting for scheme / batch cycle" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Payments per hour" subtitle="By outcome, last 24h" right={<Legend />} />
          <div className="h-72 px-3 py-4" role="img" aria-label="Stacked bar chart of payments per hour by outcome">
            <ResponsiveContainer>
              <BarChart data={hourly} margin={{ top: 6, right: 8, bottom: 0, left: -16 }} barCategoryGap={4}>
                <CartesianGrid vertical={false} stroke="rgb(160 170 255 / 0.08)" />
                <XAxis dataKey="label" {...AXIS} interval="preserveStartEnd" minTickGap={18} />
                <YAxis {...AXIS} allowDecimals={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgb(143 107 255 / 0.08)" }} />
                {stackBars(16)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="By rail" subtitle="Instant · Batch · RTGS" />
          <div className="h-72 px-3 py-4" role="img" aria-label="Stacked bar chart of payments by rail and outcome">
            <ResponsiveContainer>
              <BarChart data={rails} margin={{ top: 6, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid vertical={false} stroke="rgb(160 170 255 / 0.08)" />
                <XAxis dataKey="label" {...AXIS} />
                <YAxis {...AXIS} allowDecimals={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgb(143 107 255 / 0.08)" }} />
                {stackBars(36)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="px-5 pb-4"><Legend /></div>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Live audit trail" subtitle="Every state transition, who / when / why" icon={<Radio className="size-4" />}
          right={<Link to="/payments"><Button variant="ghost" size="sm">All payments <ArrowRight className="size-3.5" /></Button></Link>} />
        <div className="divide-line divide-y">
          {events.data?.map((e) => (
            <Link key={e.id} to={`/payments/${e.paymentId}`} className="hover:bg-space-800/50 grid grid-cols-[80px_110px_150px_1fr_auto] items-center gap-4 px-5 py-2.5 text-sm transition">
              <Mono className="text-dim">{time(e.createdAt)}</Mono>
              <StatusBadge status={e.toStatus} />
              <Mono className="text-cyan truncate">{e.message ?? "—"}</Mono>
              <span className="text-muted truncate">{e.payment?.creditorName} · {e.detail}</span>
              <span className="font-mono text-xs">{money(e.payment?.amount)}</span>
            </Link>
          ))}
        </div>
      </Card>
    </>
  );
}
