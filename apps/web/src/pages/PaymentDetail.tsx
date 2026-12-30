import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, Copy, GitBranch, RefreshCcw, Search, ShieldAlert } from "lucide-react";
import { api, errorCode, errorMessage } from "~/lib/api";
import { useToast } from "~/lib/toast";
import { cn, dateTime, money } from "~/lib/utils";
import type { Payment, PaymentStatus } from "~/lib/types";
import { Badge, Button, Card, CardHeader, ErrorBox, Loading, Mono, RailBadge, StatusBadge } from "~/components/ui";

/* ---------- State machine diagram: highlights the path this payment actually took ---------- */
const NODES: Record<PaymentStatus, [number, number]> = {
  INITIATED: [20, 95], SENT: [200, 95], ACCEPTED: [400, 20], REJECTED: [400, 95], UNKNOWN: [400, 170], REVERSED: [600, 132],
};
const EDGES: [PaymentStatus, PaymentStatus][] = [
  ["INITIATED", "SENT"], ["INITIATED", "REJECTED"], ["SENT", "ACCEPTED"], ["SENT", "REJECTED"], ["SENT", "UNKNOWN"],
  ["UNKNOWN", "ACCEPTED"], ["UNKNOWN", "REVERSED"], ["REJECTED", "REVERSED"],
];
const NODE_COLOR: Record<PaymentStatus, string> = {
  INITIATED: "#9aa3c7", SENT: "#5ef2ff", ACCEPTED: "#3dffa8", REJECTED: "#ff5c7a", UNKNOWN: "#ffb547", REVERSED: "#b9a6ff",
};

function StateMachine({ p }: { p: Payment }) {
  const path = new Set((p.events ?? []).filter((e) => e.fromStatus && e.fromStatus !== e.toStatus).map((e) => `${e.fromStatus}>${e.toStatus}`));
  const visited = new Set<PaymentStatus>((p.events ?? []).map((e) => e.toStatus));
  const W = 130, H = 38;
  return (
    <svg viewBox="0 0 750 215" className="w-full">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ff4fd8" /></marker>
        <marker id="arr-dim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#3a4075" /></marker>
      </defs>
      {EDGES.map(([a, b]) => {
        const [x1, y1] = NODES[a], [x2, y2] = NODES[b];
        const sx = x1 + W, sy = y1 + H / 2, ex = x2, ey = y2 + H / 2, mx = (sx + ex) / 2;
        const on = path.has(`${a}>${b}`);
        return <path key={a + b} d={`M${sx},${sy} C${mx},${sy} ${mx},${ey} ${ex - 2},${ey}`} fill="none"
          stroke={on ? "#ff4fd8" : "#262b5a"} strokeWidth={on ? 2.5 : 1.5} className={on ? "flow-line" : ""} markerEnd={`url(#${on ? "arr" : "arr-dim"})`} />;
      })}
      {(Object.keys(NODES) as PaymentStatus[]).map((s) => {
        const [x, y] = NODES[s];
        const cur = p.status === s, seen = visited.has(s);
        return (
          <g key={s}>
            {cur && <rect x={x - 4} y={y - 4} width={W + 8} height={H + 8} rx={12} fill="none" stroke={NODE_COLOR[s]} strokeOpacity={0.5} className="pulse-dot" />}
            <rect x={x} y={y} width={W} height={H} rx={9} fill={cur ? `${NODE_COLOR[s]}22` : "#0c0f26"} stroke={seen ? NODE_COLOR[s] : "#262b5a"} strokeWidth={cur ? 2 : 1} />
            <text x={x + W / 2} y={y + H / 2 + 4} textAnchor="middle" fontFamily="JetBrains Mono Variable, monospace" fontSize={12} fontWeight={600} fill={seen ? "#eef1ff" : "#4b5280"}>{s}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function PaymentDetail() {
  const { id = "" } = useParams();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["payment", id], queryFn: () => api.payment(id) });

  const enquiry = useMutation({
    mutationFn: () => api.statusEnquiry(id),
    onSuccess: (p) => { toast(p.status === "ACCEPTED" ? "success" : "warn", `Status enquiry → ${p.status}`, p.status === "ACCEPTED" ? "Scheme confirms the beneficiary was credited. No resend needed." : "Scheme has no successful record. Payer has been credited back."); qc.invalidateQueries(); },
    onError: (e) => toast("error", "Status enquiry refused", errorMessage(e)),
  });
  const resend = useMutation({
    mutationFn: () => api.resend(id),
    onError: (e) => toast(errorCode(e) === "RESEND_BLOCKED" ? "warn" : "error", "Resend blocked by design", errorMessage(e)),
  });

  if (q.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorBox error={errorMessage(q.error)} />;
  const p = q.data;
  const pending = p.status === "UNKNOWN" || (p.status === "SENT" && p.rail !== "BATCH");
  const copy = (v: string) => { navigator.clipboard.writeText(v); toast("info", "Copied", v); };

  return (
    <>
      <Link to="/payments" className="text-muted hover:text-ink mb-4 inline-flex items-center gap-1.5 text-sm"><ArrowLeft className="size-4" /> Payments</Link>

      <Card className="relative overflow-hidden p-6">
        <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-violet/15 blur-3xl" />
        <div className="flex flex-wrap items-start gap-6">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2"><RailBadge rail={p.rail} /><StatusBadge status={p.status} />{p.reasonCode && <Badge tone="muted"><Mono>{p.reasonCode}</Mono></Badge>}<Badge tone="muted">scenario: {p.scenario}</Badge></div>
            <div className="text-4xl font-bold tracking-tight">{money(p.amount)}</div>
            <div className="text-muted mt-1">to <span className="text-ink font-semibold">{p.creditorName}</span> · {p.creditorBank} · {p.creditorAccount}{p.proxyValue && <> · via proxy {p.proxyType} <Mono>{p.proxyValue}</Mono></>}</div>
            {p.reasonText && <div className="text-muted mt-2 text-sm">Reason: {p.reasonText}</div>}
          </div>
          <div className="flex flex-col gap-2">
            {pending && <Button variant="primary" onClick={() => enquiry.mutate()} loading={enquiry.isPending}><Search className="size-4" />Status enquiry (pacs.028)</Button>}
            <Button variant="danger" onClick={() => resend.mutate()} loading={resend.isPending}><RefreshCcw className="size-4" />Resend payment</Button>
          </div>
        </div>
        {p.status === "UNKNOWN" && (
          <div className="border-warn/40 bg-warn/10 mt-5 flex items-start gap-3 rounded-xl border p-4 text-sm">
            <ShieldAlert className="text-warn mt-0.5 size-5 shrink-0" />
            <div><b className="text-warn">Outcome unknown.</b> The scheme may already have credited the beneficiary. Resending could pay twice. Funds are held in the suspense GL until a status enquiry confirms ACCEPTED, or we reverse.</div>
          </div>
        )}
        <div className="border-line mt-6 grid grid-cols-2 gap-4 border-t pt-5 text-sm md:grid-cols-4">
          {[["End-to-end ID", p.endToEndId], ["Idempotency-Key", p.idempotencyKey], ["Debit account", p.debitAccountNo], ["Created by", p.createdBy]].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <div className="text-dim text-[11px] font-semibold tracking-wider uppercase">{k}</div>
              <button onClick={() => copy(v)} className="hover:text-cyan flex max-w-full items-center gap-1.5 font-mono text-xs"><span className="truncate">{v}</span><Copy className="size-3 shrink-0" /></button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="State machine" subtitle="Only legal transitions are possible; the highlighted path is what happened to this payment" icon={<GitBranch className="size-4" />} />
        <div className="px-6 py-5"><StateMachine p={p} /></div>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Audit trail" subtitle="ISO 20022 messages and every transition" />
          <ol className="relative px-6 py-5">
            <span className="bg-line absolute top-6 bottom-6 left-[31px] w-px" />
            {p.events?.map((e) => (
              <li key={e.id} className="relative flex gap-4 pb-5 last:pb-0">
                <span className={cn("relative z-10 mt-1 size-3.5 shrink-0 rounded-full border-2 border-space-900")} style={{ background: NODE_COLOR[e.toStatus] }} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {e.fromStatus && e.fromStatus !== e.toStatus ? <><Mono className="text-dim">{e.fromStatus}</Mono><span className="text-dim">→</span></> : null}
                    <StatusBadge status={e.toStatus} />
                    {e.message && <Badge tone="info"><Mono>{e.message}</Mono></Badge>}
                    <span className="text-dim ml-auto font-mono text-xs">{dateTime(e.createdAt)} · {e.actor}</span>
                  </div>
                  <div className="text-muted mt-1 text-sm">{e.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Ledger postings" subtitle="Double entry: debits = credits" icon={<BookOpen className="size-4" />} />
          {p.ledger?.length ? (
            <table className="w-full table-fixed text-sm">
              <thead><tr className="border-line text-dim border-b text-[11px] tracking-wider uppercase"><th className="px-4 py-2 text-left">Account</th><th className="w-32 px-4 py-2 text-right">Debit</th><th className="w-32 px-4 py-2 text-right">Credit</th></tr></thead>
              <tbody>
                {p.ledger.map((l) => (
                  <tr key={l.id} className="border-line/60 border-b last:border-0" title={l.narrative}>
                    <td className="truncate px-4 py-2.5"><Mono>{l.accountNo}</Mono><div className="text-dim truncate text-xs">{l.narrative}</div></td>
                    <td className="text-bad px-4 py-2.5 text-right font-mono">{l.direction === "DEBIT" ? money(l.amount) : ""}</td>
                    <td className="text-ok px-4 py-2.5 text-right font-mono">{l.direction === "CREDIT" ? money(l.amount) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="text-muted p-6 text-sm">No postings: rejected before the payer was debited.</div>}
        </Card>
      </div>
    </>
  );
}
