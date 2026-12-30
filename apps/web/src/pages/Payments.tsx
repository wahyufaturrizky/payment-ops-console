import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, Layers, Plus, Search, Timer } from "lucide-react";
import { api, errorMessage } from "~/lib/api";
import { useToast } from "~/lib/toast";
import { ago, money } from "~/lib/utils";
import type { Payment } from "~/lib/types";
import { Button, Card, Empty, ErrorBox, Input, Loading, Mono, PageHeader, RailBadge, Select, StatusBadge } from "~/components/ui";

const col = createColumnHelper<Payment>();
const STATUSES = ["", "INITIATED", "SENT", "ACCEPTED", "REJECTED", "UNKNOWN", "REVERSED"];

export default function Payments() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const status = sp.get("status") ?? "";
  const rail = sp.get("rail") ?? "";
  const page = Number(sp.get("page") ?? 1);
  const [q, setQ] = useState(sp.get("q") ?? "");

  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); if (k !== "page") n.delete("page"); setSp(n); };

  const query = useQuery({
    queryKey: ["payments", { status, rail, q: sp.get("q"), page }],
    queryFn: () => api.payments({ status: status || undefined, rail: rail || undefined, q: sp.get("q") || undefined, page, pageSize: 20 }),
    placeholderData: keepPreviousData,
  });

  const batchPay = useMutation({
    mutationFn: api.batchCycle,
    onSuccess: (r) => { toast("success", "Batch clearing cycle complete", `${r.batchSize} in batch · ${r.accepted} accepted · ${r.rejected} rejected`); qc.invalidateQueries(); },
    onError: (e) => toast("error", "Batch cycle failed", errorMessage(e)),
  });
  const sweep = useMutation({
    mutationFn: api.sweep,
    onSuccess: (r) => { toast(r.flagged ? "warn" : "info", "Stuck-payment sweep", r.flagged ? `${r.flagged} SENT payment(s) flagged UNKNOWN` : "Nothing stuck in SENT"); qc.invalidateQueries(); },
  });

  const columns = useMemo(() => [
    col.accessor("createdAt", { header: "Created", cell: (c) => <span className="text-muted text-xs">{ago(c.getValue())}</span> }),
    col.accessor("endToEndId", { header: "End-to-end ID", cell: (c) => <Mono className="text-cyan">{c.getValue()}</Mono> }),
    col.accessor("rail", { header: "Rail", cell: (c) => <RailBadge rail={c.getValue()} /> }),
    col.accessor("creditorName", {
      header: "Beneficiary",
      cell: (c) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{c.getValue()}</div>
          <div className="text-dim truncate text-xs">{c.row.original.proxyValue ? `Proxy ${c.row.original.proxyType} ${c.row.original.proxyValue}` : `${c.row.original.creditorBank} · ${c.row.original.creditorAccount}`}</div>
        </div>
      ),
    }),
    col.accessor("debitAccountNo", { header: "Debit acct", cell: (c) => <Mono className="text-muted">{c.getValue()}</Mono> }),
    col.accessor("amount", { header: () => <div className="text-right">Amount</div>, cell: (c) => <div className="text-right font-mono font-semibold">{money(c.getValue())}</div> }),
    col.accessor("status", { header: "Status", cell: (c) => <StatusBadge status={c.getValue()} /> }),
    col.accessor("reasonCode", { header: "Reason", cell: (c) => <Mono className="text-dim">{c.getValue() ?? ""}</Mono> }),
  ], []);

  const table = useReactTable({ data: query.data?.items ?? [], columns, getCoreRowModel: getCoreRowModel() });
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 20));

  return (
    <>
      <PageHeader eyebrow="Payments" title="Payment ledger" subtitle="Every payment with its full state history. Click a row to investigate, enquire or see the double-entry postings."
        right={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => sweep.mutate()} loading={sweep.isPending} title="Flag SENT real-time payments older than 10s as UNKNOWN"><Timer className="size-4" />Sweep stuck</Button>
            <Button variant="cyan" onClick={() => batchPay.mutate()} loading={batchPay.isPending}><Layers className="size-4" />Run batch cycle</Button>
            <Link to="/payments/new"><Button variant="primary"><Plus className="size-4" />New payment</Button></Link>
          </div>
        } />

      <Card>
        <div className="border-line flex flex-wrap items-center gap-3 border-b p-4">
          <form className="relative min-w-64 flex-1" onSubmit={(e) => { e.preventDefault(); set("q", q.trim()); }}>
            <Search className="text-dim absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search e2e ID, idempotency key, beneficiary, reference, account…" className="pl-9" />
          </form>
          <Select value={status} onChange={(e) => set("status", e.target.value)} className="w-44">
            {STATUSES.map((s) => <option key={s} value={s}>{s || "All statuses"}</option>)}
          </Select>
          <Select value={rail} onChange={(e) => set("rail", e.target.value)} className="w-40">
            <option value="">All rails</option><option value="INSTANT">Instant</option><option value="BATCH">Batch</option><option value="RTGS">RTGS</option>
          </Select>
        </div>

        {query.isLoading ? <Loading /> : query.error ? <div className="p-4"><ErrorBox error={errorMessage(query.error)} /></div> : !query.data?.items.length ? (
          <Empty title="No payments match" body="Try clearing the filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="border-line border-b">
                    {hg.headers.map((h) => <th key={h.id} className="text-dim px-4 py-3 text-left text-[11px] font-semibold tracking-wider uppercase">{flexRender(h.column.columnDef.header, h.getContext())}</th>)}
                  </tr>
                ))}
              </thead>
              <tbody className={query.isFetching ? "opacity-70 transition" : "transition"}>
                {table.getRowModel().rows.map((r) => (
                  <tr key={r.id} onClick={() => nav(`/payments/${r.original.id}`)} className="border-line/60 hover:bg-space-800/60 cursor-pointer border-b last:border-0">
                    {r.getVisibleCells().map((c) => <td key={c.id} className="max-w-64 px-4 py-3">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-line text-muted flex items-center justify-between border-t px-4 py-3 text-sm">
          <span>{query.data?.total ?? 0} payments</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => set("page", String(page - 1))}><ChevronLeft className="size-4" /></Button>
            <span className="font-mono text-xs">{page} / {pages}</span>
            <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => set("page", String(page + 1))}><ChevronRight className="size-4" /></Button>
          </div>
        </div>
      </Card>
    </>
  );
}
