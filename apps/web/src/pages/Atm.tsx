import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CreditCard, FileSearch, RotateCcw } from "lucide-react";
import { api, errorMessage } from "~/lib/api";
import { useToast } from "~/lib/toast";
import { cn, money, time } from "~/lib/utils";
import type { AtmMessage, AtmTxn } from "~/lib/types";
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Loading, Mono, PageHeader, Select, StatusBadge } from "~/components/ui";

const SCENARIOS = [
  { v: "OK", t: "Normal", d: "0200 → 0210 (00), cash taken" },
  { v: "TIMEOUT_REVERSAL", t: "Timeout", d: "Acquirer times out → 0420 reversal" },
  { v: "NO_CASH_NO_REVERSAL", t: "Debited, no cash", d: "Dispenser fault, reversal lost" },
  { v: "ISSUER_DOWN", t: "Issuer down", d: "DE39 = 91" },
  { v: "AUTO", t: "Random", d: "Realistic mix" },
];
const LANES = ["ACQ", "SW", "ISS"] as const;
const LANE_LABEL = { ACQ: "Acquirer (ATM)", SW: "Switch", ISS: "Issuer" };
const DE_NAMES: Record<string, string> = { 2: "PAN", 3: "Proc code", 4: "Amount", 7: "Tx date/time", 11: "STAN", 37: "RRN", 38: "Auth code", 39: "Response", 41: "Terminal", 42: "Merchant", 49: "Currency", 52: "PIN block", 90: "Original data" };
const MTI_COLOR: Record<string, string> = { "0200": "#5ef2ff", "0210": "#3dffa8", "0420": "#ff4fd8", "0430": "#b9a6ff" };

function Ladder({ msgs }: { msgs: AtmMessage[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const x = (l: string) => ({ ACQ: 12, SW: 50, ISS: 88 })[l.slice(0, 3) === "OPS" ? "ACQ" : (l as "ACQ")] ?? 50;
  return (
    <div>
      <div className="grid grid-cols-3 px-2 text-center text-xs font-semibold">{LANES.map((l) => <div key={l} className="text-muted">{LANE_LABEL[l]}</div>)}</div>
      <div className="relative mt-2" style={{ height: msgs.length * 46 + 10 }}>
        {LANES.map((l) => <div key={l} className="bg-line absolute top-0 bottom-0 w-px" style={{ left: `${x(l)}%` }} />)}
        {msgs.map((m, i) => {
          const [from, to] = m.direction.split("→");
          const a = x(from), b = x(to), c = MTI_COLOR[m.mti] ?? "#ffc861";
          const left = Math.min(a, b), width = Math.abs(b - a);
          return (
            <button key={m.id} onClick={() => setOpen(open === m.id ? null : m.id)} className="group absolute" style={{ top: i * 46 + 8, left: `${left}%`, width: `${width}%`, height: 36 }}>
              <div className="absolute top-1/2 right-0 left-0 h-0.5" style={{ background: c, boxShadow: `0 0 10px ${c}` }} />
              <div className="absolute top-1/2 size-0 -translate-y-1/2 border-y-[6px] border-y-transparent" style={b > a ? { right: -2, borderLeft: `9px solid ${c}` } : { left: -2, borderRight: `9px solid ${c}` }} />
              <span className="border-line bg-space-900 absolute top-0 left-1/2 -translate-x-1/2 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold transition group-hover:scale-110" style={{ color: c }}>
                {m.mti}{m.fields["39"] ? ` · ${m.fields["39"]}` : ""}
              </span>
            </button>
          );
        })}
      </div>
      {msgs.filter((m) => m.id === open).map((m) => (
        <div key={m.id} className="border-line bg-space-950 mt-3 rounded-xl border p-3">
          <div className="mb-2 flex items-center gap-2 text-sm"><Mono className="text-cyan font-bold">MTI {m.mti}</Mono><span className="text-dim">{m.direction}</span></div>
          <div className="grid grid-cols-[70px_110px_1fr] gap-x-3 gap-y-1 font-mono text-xs">
            {Object.entries(m.fields).filter(([, v]) => v != null).map(([k, v]) => (
              <div key={k} className="contents"><span className="text-gold">{/^\d+$/.test(k) ? `DE${k}` : k}</span><span className="text-dim">{DE_NAMES[k] ?? ""}</span><span className="break-all">{String(v)}</span></div>
            ))}
          </div>
        </div>
      ))}
      <div className="text-dim mt-2 text-xs">Click a message to inspect its data elements.</div>
    </div>
  );
}

export default function Atm() {
  const toast = useToast();
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["accounts"], queryFn: api.accounts });
  const list = useQuery({ queryKey: ["atm", "list"], queryFn: () => api.atmTxns() });
  const [picked, setSel] = useState<string | null>(null);
  const [form, setForm] = useState({ pan: "4111111111111111", accountNo: "1001000002", terminalId: "ATM00042", amount: "200", scenario: "OK" });
  const sel = picked ?? list.data?.[0]?.id ?? null;
  const detail = useQuery({ queryKey: ["atm", "detail", sel], queryFn: () => api.atmTxn(sel!), enabled: !!sel });

  const withdraw = useMutation({
    mutationFn: () => api.withdraw(form),
    onSuccess: (t: AtmTxn) => {
      setSel(t.id);
      toast(t.status === "APPROVED" ? "success" : t.status === "SUSPECT" ? "warn" : "info", `${t.status} · DE39 ${t.responseCode} ${t.responseText}`, `RRN ${t.rrn} · EJ ${t.ejournal}`);
      qc.invalidateQueries();
    },
    onError: (e) => toast("error", "Withdrawal failed", errorMessage(e)),
  });
  const reverse = useMutation({
    mutationFn: (id: string) => api.atmReverse(id),
    onSuccess: () => { toast("success", "Manual 0420 reversal posted", "Customer credited back"); qc.invalidateQueries(); },
    onError: (e) => toast("error", "Reversal refused", errorMessage(e)),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const t = detail.data;

  return (
    <>
      <PageHeader eyebrow="Card switch · ISO 8583" title={<>ATM switch <span className="grad-text">simulator</span></>}
        subtitle='Acquirer → switch → issuer, with reversals. Reproduce and fix the classic complaint: "I was debited but no cash came out."' />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader title="Cash withdrawal" subtitle="DE3 = 010000" icon={<Banknote className="size-4" />} />
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Card (PAN)" hint="Luhn-checked"><Input value={form.pan} onChange={set("pan")} className="font-mono" /></Field>
              <Field label="Terminal (DE41)"><Input value={form.terminalId} onChange={set("terminalId")} className="font-mono" /></Field>
              <Field label="Account"><Select value={form.accountNo} onChange={set("accountNo")}>{accounts.data?.filter((a) => a.type === "CASA").map((a) => <option key={a.accountNo} value={a.accountNo}>{a.accountNo} · {money(a.balance)}</option>)}</Select></Field>
              <Field label="Amount (USD)" hint="Multiples of 10, max 3,000"><Input value={form.amount} onChange={set("amount")} className="font-mono" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {SCENARIOS.map((s) => (
                <button key={s.v} type="button" onClick={() => setForm((f) => ({ ...f, scenario: s.v }))}
                  className={cn("border-line bg-space-900/60 rounded-xl border p-3 text-left text-sm transition", form.scenario === s.v && "glow-ring bg-space-800", s.v === "AUTO" && "col-span-2")}>
                  <div className="font-semibold">{s.t}</div><div className="text-dim text-xs">{s.d}</div>
                </button>
              ))}
            </div>
            <Button variant="primary" className="w-full" size="lg" onClick={() => withdraw.mutate()} loading={withdraw.isPending}><CreditCard className="size-4" />Insert card & withdraw</Button>
          </div>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader title={t ? <>RRN <Mono className="text-cyan">{t.rrn}</Mono></> : "Message flow"} subtitle={t ? `STAN ${t.stan} · ${t.terminalId} · ${t.panMasked}` : "Select or create a transaction"}
            right={t && <StatusBadge status={t.status} />} />
          {!sel ? <Empty icon={<FileSearch className="size-8" />} title="No transaction selected" body="Run a withdrawal or pick one from the list below." /> : detail.isLoading || !t ? <Loading /> : (
            <div className="p-5">
              <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                {[["Amount", money(t.amount)], ["DE39", `${t.responseCode} · ${t.responseText}`], ["Auth (DE38)", t.authCode ?? "—"], ["Electronic journal", t.ejournal.replace("_", " ")]].map(([k, v]) => (
                  <div key={k} className="border-line bg-space-900/60 rounded-xl border p-3"><div className="text-dim text-[11px] font-semibold tracking-wider uppercase">{k}</div><div className="mt-1 font-mono text-sm font-semibold">{v}</div></div>
                ))}
              </div>
              {t.status === "SUSPECT" && (
                <div className="border-warn/40 bg-warn/10 mb-5 rounded-xl border p-4 text-sm">
                  <div className="text-warn mb-1 font-semibold">Customer debited, cash not dispensed</div>
                  <ol className="text-muted mb-3 list-decimal space-y-0.5 pl-5">
                    <li>Found by RRN/STAN: approved (00), account debited</li>
                    <li>No 0420 reversal received from the acquirer</li>
                    <li>Electronic Journal: <b className="text-ink">NOT DISPENSED</b> → ATM balancing will show a cash surplus</li>
                  </ol>
                  <Button variant="primary" onClick={() => reverse.mutate(t.id)} loading={reverse.isPending}><RotateCcw className="size-4" />Raise manual 0420 & refund customer</Button>
                </div>
              )}
              <Ladder msgs={t.messages ?? []} />
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Transactions" subtitle="Most recent first" />
        {list.isLoading ? <Loading /> : !list.data?.length ? <Empty title="No ATM transactions" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-line text-dim border-b text-[11px] tracking-wider uppercase">{["Time", "RRN", "Terminal", "Card", "Account", "Amount", "DE39", "EJ", "Status"].map((h) => <th key={h} className="px-4 py-3 text-left">{h}</th>)}</tr></thead>
              <tbody>
                {list.data.map((x) => (
                  <tr key={x.id} onClick={() => setSel(x.id)} className={cn("border-line/60 hover:bg-space-800/60 cursor-pointer border-b last:border-0", sel === x.id && "bg-space-800/70")}>
                    <td className="text-dim px-4 py-2.5 font-mono text-xs">{time(x.createdAt)}</td>
                    <td className="text-cyan px-4 py-2.5 font-mono text-xs">{x.rrn}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{x.terminalId}</td>
                    <td className="text-muted px-4 py-2.5 font-mono text-xs">{x.panMasked}</td>
                    <td className="text-muted px-4 py-2.5 font-mono text-xs">{x.accountNo}</td>
                    <td className="px-4 py-2.5 font-mono">{money(x.amount)}</td>
                    <td className="px-4 py-2.5"><Badge tone={x.responseCode === "00" ? "ok" : "bad"}><Mono>{x.responseCode}</Mono> {x.responseText}</Badge></td>
                    <td className="text-muted px-4 py-2.5 text-xs">{x.ejournal.replace("_", " ")}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={x.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
