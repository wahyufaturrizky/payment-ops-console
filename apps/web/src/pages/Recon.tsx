import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Code2, Play, Scale, ShieldCheck, Undo2 } from "lucide-react";
import { api, errorCode, errorMessage } from "~/lib/api";
import { useToast } from "~/lib/toast";
import { useUser } from "~/lib/user";
import { cn, dateTime, money, today } from "~/lib/utils";
import type { BreakType, ReconBreak } from "~/lib/types";
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Loading, Mono, PageHeader, Select, StatusBadge } from "~/components/ui";

const BREAK_INFO: Record<BreakType, { label: string; tone: "bad" | "warn" | "magenta" | "violet" | "info"; hint: string; action: string }> = {
  MISSING_IN_SETTLEMENT: { label: "Ours only", tone: "bad", hint: "We booked it as paid, the scheme report doesn't have it", action: "CHASE_SCHEME" },
  MISSING_IN_LEDGER: { label: "Theirs only", tone: "magenta", hint: "Scheme settled something we have no record of", action: "RAISE_DISPUTE" },
  AMOUNT_MISMATCH: { label: "Amount", tone: "warn", hint: "Both sides have it, amounts differ", action: "RAISE_DISPUTE" },
  STATUS_MISMATCH: { label: "Status", tone: "violet", hint: "Scheme says settled, we say UNKNOWN/REVERSED: enquire before crediting", action: "MANUAL_MATCH" },
  DUPLICATE: { label: "Duplicate", tone: "info", hint: "Same reference settled more than once", action: "RAISE_DISPUTE" },
};

const SQL = `WITH ours AS (
  SELECT "endToEndId" ref, amount, status FROM "Payment"
  WHERE to_char("sentAt",'YYYY-MM-DD') = $1
), theirs AS (
  SELECT "txnRef" ref, SUM(amount) amount, COUNT(*) cnt, MAX(status) status
  FROM "SettlementRecord" WHERE "businessDate" = $1 GROUP BY "txnRef"
)
SELECT COALESCE(o.ref, t.ref) ref, ...,
  CASE WHEN t.cnt > 1        THEN 'DUPLICATE'
       WHEN o.ref IS NULL    THEN 'MISSING_IN_LEDGER'
       WHEN t.ref IS NULL AND o.status='ACCEPTED' THEN 'MISSING_IN_SETTLEMENT'
       WHEN o.status <> 'ACCEPTED' THEN 'STATUS_MISMATCH'
       WHEN o.amount <> t.amount   THEN 'AMOUNT_MISMATCH' END break_type
FROM ours o FULL OUTER JOIN theirs t ON t.ref = o.ref;`;

function BreakRow({ b, actions }: { b: ReconBreak; actions: string[] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useUser();
  const info = BREAK_INFO[b.breakType];
  const [action, setAction] = useState(info.action);
  const [notes, setNotes] = useState("");
  const done = () => qc.invalidateQueries();
  const onErr = (e: unknown) => toast(errorCode(e) === "FOUR_EYES" ? "warn" : "error", errorCode(e) === "FOUR_EYES" ? "Four-eyes control" : "Action failed", errorMessage(e));
  const propose = useMutation({ mutationFn: () => api.propose(b.id, action, notes), onSuccess: () => { toast("info", "Proposed for approval", `${action} by ${user}: switch to another user to approve`); done(); }, onError: onErr });
  const approve = useMutation({ mutationFn: () => api.approve(b.id), onSuccess: () => { toast("success", "Approved & resolved", `Checker ${user}`); done(); }, onError: onErr });
  const reject = useMutation({ mutationFn: () => api.rejectProposal(b.id), onSuccess: () => { toast("info", "Returned to maker"); done(); }, onError: onErr });

  return (
    <tr className="border-line/60 border-b align-top last:border-0">
      <td className="px-4 py-3"><Badge tone={info.tone}>{info.label}</Badge><div className="text-dim mt-1.5 max-w-56 text-xs">{info.hint}</div></td>
      <td className="px-4 py-3"><Mono className="text-cyan break-all">{b.txnRef}</Mono><div className="text-dim mt-1 text-xs">{b.run?.businessDate}</div></td>
      <td className="px-4 py-3 text-right font-mono">{money(b.ourAmount)}<div className="text-dim text-xs">{b.ourStatus ?? "—"}</div></td>
      <td className="px-4 py-3 text-right font-mono">{money(b.theirAmount)}<div className="text-dim text-xs">{b.theirStatus ?? "—"}</div></td>
      <td className="px-4 py-3"><StatusBadge status={b.status} />{b.proposedBy && <div className="text-dim mt-1 text-xs">maker {b.proposedBy}{b.approvedBy && <> · checker {b.approvedBy}</>}</div>}</td>
      <td className="w-[340px] px-4 py-3">
        {b.status === "OPEN" && (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Select value={action} onChange={(e) => setAction(e.target.value)} className="h-8 text-xs">{actions.map((a) => <option key={a}>{a}</option>)}</Select>
              <Button size="sm" variant="cyan" onClick={() => propose.mutate()} loading={propose.isPending}>Propose</Button>
            </div>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Investigation notes…" className="h-8 text-xs" />
          </div>
        )}
        {b.status === "PENDING_APPROVAL" && (
          <div className="flex flex-col gap-2">
            <div className="text-sm"><Mono className="text-gold">{b.action}</Mono>{b.notes && <span className="text-muted"> · {b.notes}</span>}</div>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => approve.mutate()} loading={approve.isPending}><Check className="size-3.5" />Approve as {user}</Button>
              <Button size="sm" variant="ghost" onClick={() => reject.mutate()} loading={reject.isPending}><Undo2 className="size-3.5" />Return</Button>
            </div>
          </div>
        )}
        {b.status === "RESOLVED" && <div className="text-ok text-sm"><ShieldCheck className="mr-1 inline size-4" />{b.action}</div>}
      </td>
    </tr>
  );
}

export default function Recon() {
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(today());
  const [inject, setInject] = useState(true);
  const [filter, setFilter] = useState("");
  const [showSql, setShowSql] = useState(false);
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity });
  const runs = useQuery({ queryKey: ["recon", "runs"], queryFn: api.reconRuns });
  const breaks = useQuery({ queryKey: ["breaks", filter], queryFn: () => api.breaks(filter || undefined) });

  const run = useMutation({
    mutationFn: () => api.runRecon(date, inject),
    onSuccess: (r) => { toast(r.breakCount ? "warn" : "success", `Recon ${r.businessDate}: ${r.matchedCount} matched, ${r.breakCount} breaks`, r.injected?.length ? `Injected: ${r.injected.map((i) => i.kind).join(", ")}` : undefined); qc.invalidateQueries(); },
    onError: (e) => toast("error", "Recon failed", errorMessage(e)),
  });
  const last = runs.data?.[0];

  return (
    <>
      <PageHeader eyebrow="End of day" title={<>Reconciliation <span className="grad-text">· maker-checker</span></>}
        subtitle="Match the hub's ledger against the scheme's settlement report. Every correction is proposed by a maker and approved by a different checker." />

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Run reconciliation" icon={<Scale className="size-4" />} />
          <div className="space-y-4 p-5">
            <Field label="Business date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <label className="border-line bg-space-900/60 flex cursor-pointer items-start gap-3 rounded-xl border p-3">
              <input type="checkbox" checked={inject} onChange={(e) => setInject(e.target.checked)} className="accent-violet mt-1 size-4" />
              <span className="text-sm"><b>Inject realistic breaks</b><span className="text-muted block text-xs">Altered amount, dropped record, duplicate and a phantom transaction in the settlement file.</span></span>
            </label>
            <Button variant="primary" className="w-full" onClick={() => run.mutate()} loading={run.isPending}><Play className="size-4" />Run matching</Button>
            <button onClick={() => setShowSql((s) => !s)} className="text-muted hover:text-cyan flex items-center gap-1.5 text-xs"><Code2 className="size-3.5" />{showSql ? "Hide" : "Show"} the matching SQL</button>
            {showSql && <pre className="border-line bg-space-950 overflow-x-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed text-[#c3cbf5]">{SQL}</pre>}
          </div>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Latest runs" subtitle={last ? `Last: ${dateTime(last.createdAt)}` : "No runs yet"} />
          {runs.isLoading ? <Loading /> : !runs.data?.length ? <Empty title="No reconciliation runs" body="Run one to compare the ledger with the settlement report." /> : (
            <div className="grid grid-cols-2 gap-3 p-5 md:grid-cols-4">
              {last && [["Our records", last.ledgerCount], ["Settlement rows", last.settleCount], ["Matched", last.matchedCount], ["Breaks", last.breakCount]].map(([k, v]) => (
                <div key={k} className="border-line bg-space-900/60 rounded-xl border p-4">
                  <div className="text-dim text-[11px] font-semibold tracking-wider uppercase">{k}</div>
                  <div className={cn("mt-1 text-2xl font-bold", k === "Breaks" && Number(v) > 0 && "text-bad", k === "Matched" && "text-ok")}>{v}</div>
                </div>
              ))}
              <div className="col-span-full flex flex-wrap gap-2">
                {runs.data.slice(0, 8).map((r) => (
                  <Badge key={r.id} tone={r.breakCount ? "warn" : "ok"}>{r.businessDate} · {dateTime(r.createdAt).slice(-8)} · {r.matchedCount}✓ {r.breakCount}✗</Badge>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Breaks" subtitle="Investigate → propose (maker) → approve (checker)"
          right={<Select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-9 w-48"><option value="">All</option><option value="OPEN">Open</option><option value="PENDING_APPROVAL">Pending approval</option><option value="RESOLVED">Resolved</option></Select>} />
        {breaks.isLoading ? <Loading /> : !breaks.data?.length ? <Empty title="No breaks" body="Clean reconciliation, or no run yet." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-line text-dim border-b text-[11px] tracking-wider uppercase">
                <th className="px-4 py-3 text-left">Type</th><th className="px-4 py-3 text-left">Reference</th><th className="px-4 py-3 text-right">Ours</th><th className="px-4 py-3 text-right">Scheme</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3 text-left">Action</th>
              </tr></thead>
              <tbody>{breaks.data.map((b) => <BreakRow key={b.id} b={b} actions={meta.data?.reconActions ?? ["CHASE_SCHEME"]} />)}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
