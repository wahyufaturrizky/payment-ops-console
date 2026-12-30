import { useState } from "react";
import { Link } from "react-router";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Fingerprint, KeyRound, RefreshCw, Send, UserCheck, Zap } from "lucide-react";
import { api, errorMessage, type CreatePaymentInput } from "~/lib/api";
import { useToast } from "~/lib/toast";
import { cn, money, newKey, time } from "~/lib/utils";
import type { Payment } from "~/lib/types";
import { Badge, Button, Card, CardHeader, Field, Input, Mono, PageHeader, RailBadge, Select, StatusBadge } from "~/components/ui";

const schema = z
  .object({
    rail: z.enum(["INSTANT", "BATCH", "RTGS"]),
    debitAccountNo: z.string().min(1, "Choose a payer account"),
    addressing: z.enum(["PROXY", "ACCOUNT"]),
    proxyType: z.enum(["MOBILE", "NATIONAL_ID", "PASSPORT", "BUSINESS_REG"]),
    proxyValue: z.string(),
    creditorAccount: z.string(),
    creditorBank: z.string(),
    creditorName: z.string(),
    amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Amount like 125.50").refine((v) => Number(v) > 0, "Must be more than 0"),
    reference: z.string().max(140),
    scenario: z.enum(["AUTO", "ACCEPT", "REJECT", "TIMEOUT"]),
  })
  .superRefine((v, ctx) => {
    if (v.addressing === "PROXY") {
      if (v.rail !== "INSTANT") ctx.addIssue({ code: "custom", path: ["addressing"], message: "Proxy IDs only work on the instant rail" });
      if (!v.proxyValue.trim()) ctx.addIssue({ code: "custom", path: ["proxyValue"], message: "Enter a proxy ID" });
    } else {
      if (!v.creditorAccount.trim()) ctx.addIssue({ code: "custom", path: ["creditorAccount"], message: "Required" });
      if (!v.creditorBank.trim()) ctx.addIssue({ code: "custom", path: ["creditorBank"], message: "Required" });
      if (!v.creditorName.trim()) ctx.addIssue({ code: "custom", path: ["creditorName"], message: "Required" });
    }
  });
type Form = z.infer<typeof schema>;

const SCENARIOS = [
  { v: "AUTO", t: "Realistic mix", d: "82% accept · 8% reject · 10% timeout" },
  { v: "ACCEPT", t: "Accept", d: "pacs.002 ACSC" },
  { v: "REJECT", t: "Reject", d: "pacs.002 RJCT → auto reversal" },
  { v: "TIMEOUT", t: "Timeout", d: "No response → UNKNOWN" },
] as const;

interface Attempt { at: string; key: string; httpStatus: number; replay: boolean; payment?: Payment; error?: string }

function toBody(f: Form): CreatePaymentInput {
  const base = { rail: f.rail, debitAccountNo: f.debitAccountNo, amount: f.amount, reference: f.reference || undefined, scenario: f.scenario };
  return f.addressing === "PROXY" ? { ...base, proxyType: f.proxyType, proxyValue: f.proxyValue.trim() } : { ...base, creditorAccount: f.creditorAccount, creditorBank: f.creditorBank, creditorName: f.creditorName };
}

export default function NewPayment() {
  const toast = useToast();
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["accounts"], queryFn: api.accounts });
  const proxies = useQuery({ queryKey: ["proxies"], queryFn: api.proxies });
  const [key, setKey] = useState(newKey);
  const [lastBody, setLastBody] = useState<CreatePaymentInput | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [lookup, setLookup] = useState<string | null>(null);

  const { register, handleSubmit, control, setValue, getValues, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { rail: "INSTANT", debitAccountNo: "1001000004", addressing: "PROXY", proxyType: "MOBILE", proxyValue: "15550100101", creditorAccount: "", creditorBank: "BNKAXXXX", creditorName: "", amount: "250.00", reference: "Invoice INV-2026-001", scenario: "AUTO" },
  });
  const [rail, addressing, scenario] = useWatch({ control, name: ["rail", "addressing", "scenario"] });

  const send = useMutation({
    mutationFn: async ({ body, k, n = 1 }: { body: CreatePaymentInput; k: string; n?: number }) => {
      const results = await Promise.allSettled(Array.from({ length: n }, () => api.createPayment(k, body)));
      return results.map((r): Attempt => r.status === "fulfilled"
        ? { at: new Date().toISOString(), key: k, httpStatus: r.value.httpStatus, replay: r.value.replay, payment: r.value.payment }
        : { at: new Date().toISOString(), key: k, httpStatus: (r.reason as { response?: { status: number } })?.response?.status ?? 0, replay: false, error: errorMessage(r.reason) });
    },
    onSuccess: (rs) => {
      setAttempts((a) => [...rs, ...a].slice(0, 20));
      const ids = new Set(rs.filter((r) => r.payment).map((r) => r.payment!.id));
      if (rs.length > 1) toast(ids.size === 1 ? "success" : "error", `${rs.length} concurrent requests → ${ids.size} payment${ids.size === 1 ? "" : "s"}`, ids.size === 1 ? "Unique constraint on the Idempotency-Key held. One debit only." : "Duplicate created!");
      else if (rs[0].error) toast("error", "Payment refused", rs[0].error);
      else if (rs[0].replay) toast("info", "Replay: original result returned", "Same key + same body → no second debit");
      else toast(rs[0].payment!.status === "ACCEPTED" ? "success" : "warn", `Payment ${rs[0].payment!.status}`, rs[0].payment!.endToEndId);
      qc.invalidateQueries();
    },
  });

  const onSubmit = (f: Form) => { const body = toBody(f); setLastBody(body); send.mutate({ body, k: key }); };
  const doLookup = async () => {
    const [t, v] = [getValues("proxyType"), getValues("proxyValue").trim()];
    try { const p = await api.lookupProxy(t, v); setLookup(`${p.name} · ${p.bankName} · ${p.accountNo}`); }
    catch (e) { setLookup(null); toast("error", "Proxy ID lookup", errorMessage(e)); }
  };
  const payers = accounts.data?.filter((a) => a.type === "CASA") ?? [];

  return (
    <>
      <PageHeader eyebrow="Initiate" title={<>New payment <span className="grad-text">· retry-safe</span></>}
        subtitle="Every request carries an Idempotency-Key. Retrying, double-clicking or a client timeout can never debit the customer twice." />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Payment instruction" subtitle="pain.001 from the channel → payment hub" icon={<Send className="size-4" />} />
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 p-5">
            <div className="grid grid-cols-3 gap-2">
              {(["INSTANT", "BATCH", "RTGS"] as const).map((r) => (
                <label key={r} className={cn("border-line bg-space-900/60 cursor-pointer rounded-xl border p-3 transition", rail === r && "glow-ring bg-space-800")}>
                  <input type="radio" value={r} {...register("rail", { onChange: () => r !== "INSTANT" && setValue("addressing", "ACCOUNT") })} className="hidden" />
                  <RailBadge rail={r} />
                  <div className="text-muted mt-2 text-xs">{r === "INSTANT" ? "Real-time 24/7, retail" : r === "BATCH" ? "Batch clearing cycle" : "RTGS, high value, gross"}</div>
                </label>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Debit (payer) account" error={errors.debitAccountNo?.message}>
                {payers.length ? (
                  <Select {...register("debitAccountNo")}>
                    {payers.map((a) => <option key={a.accountNo} value={a.accountNo}>{a.accountNo} · {a.name} · {money(a.balance)}</option>)}
                  </Select>
                ) : <Input disabled placeholder="Loading accounts…" />}
              </Field>
              <Field label="Amount (USD)" error={errors.amount?.message} hint="String in, decimal in the DB. Never a float.">
                <Input {...register("amount")} inputMode="decimal" className="font-mono" />
              </Field>
            </div>

            <div>
              <div className="mb-2 flex gap-2">
                {(["PROXY", "ACCOUNT"] as const).map((a) => (
                  <label key={a} className={cn("cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold", addressing === a ? "border-cyan/60 bg-cyan/10 text-cyan" : "border-line text-muted", a === "PROXY" && rail !== "INSTANT" && "pointer-events-none opacity-40")}>
                    <input type="radio" value={a} {...register("addressing")} className="hidden" />{a === "PROXY" ? "Proxy ID" : "Account number"}
                  </label>
                ))}
              </div>
              {errors.addressing && <div className="text-bad mb-2 text-xs">{errors.addressing.message}</div>}
              {addressing === "PROXY" ? (
                <div className="grid gap-3 md:grid-cols-[180px_1fr_auto]">
                  <Select {...register("proxyType")}><option>MOBILE</option><option>NATIONAL_ID</option><option>PASSPORT</option><option>BUSINESS_REG</option></Select>
                  <div><Input {...register("proxyValue", { onChange: () => setLookup(null) })} placeholder="15550100101" className="font-mono" list="proxy-list" />{errors.proxyValue && <div className="text-bad mt-1 text-xs">{errors.proxyValue.message}</div>}</div>
                  <Button type="button" variant="cyan" onClick={doLookup}><UserCheck className="size-4" />Look up</Button>
                  <datalist id="proxy-list">{proxies.data?.map((p) => <option key={p.id} value={p.value}>{p.type} · {p.name}</option>)}</datalist>
                  {lookup && <div className="text-ok text-sm md:col-span-3">✓ Registered to <b>{lookup}</b>: confirm with the customer before sending.</div>}
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Beneficiary name" error={errors.creditorName?.message}><Input {...register("creditorName")} placeholder="Sample Builder" /></Field>
                  <Field label="Account no" error={errors.creditorAccount?.message}><Input {...register("creditorAccount")} className="font-mono" placeholder="5512345678" /></Field>
                  <Field label="Bank (BIC)" error={errors.creditorBank?.message}><Select {...register("creditorBank")}><option>BNKAXXXX</option><option>BNKBXXXX</option><option>BNKCXXXX</option></Select></Field>
                </div>
              )}
              <div className="text-dim mt-2 text-xs">Try <Mono>15550100199</Mono> for a sanctions hit, or payer <Mono>1001000005</Mono> for insufficient funds.</div>
            </div>

            <Field label="Reference"><Input {...register("reference")} /></Field>

            <div>
              <div className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase">Scheme simulator: how should the scheme behave?</div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {SCENARIOS.map((s) => (
                  <label key={s.v} className={cn("border-line bg-space-900/60 cursor-pointer rounded-xl border p-3 text-sm transition", scenario === s.v && "glow-ring bg-space-800")}>
                    <input type="radio" value={s.v} {...register("scenario")} className="hidden" />
                    <div className="font-semibold">{s.t}</div><div className="text-dim mt-0.5 text-xs">{s.d}</div>
                  </label>
                ))}
              </div>
            </div>

            <div className="border-line flex flex-wrap items-center gap-3 border-t pt-5">
              <div className="border-line bg-space-900 flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 py-2">
                <KeyRound className="text-gold size-4 shrink-0" /><span className="text-dim text-xs">Idempotency-Key</span><Mono className="truncate">{key}</Mono>
              </div>
              <Button type="button" variant="ghost" onClick={() => { setKey(newKey()); toast("info", "New Idempotency-Key", "Next send is a brand new payment"); }}><RefreshCw className="size-4" />New key</Button>
              <Button type="submit" variant="primary" size="lg" loading={send.isPending}><Send className="size-4" />Send payment</Button>
            </div>
          </form>
        </Card>

        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Idempotency lab" subtitle="Prove a retry can't pay twice" icon={<Fingerprint className="size-4" />} />
            <div className="space-y-3 p-5">
              <p className="text-muted text-sm">After sending, replay the <b>exact same request with the same key</b>, as a mobile app does after a network timeout.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="cyan" disabled={!lastBody || send.isPending} onClick={() => lastBody && send.mutate({ body: lastBody, k: key })}><RefreshCw className="size-4" />Retry same key</Button>
                <Button variant="secondary" disabled={!lastBody || send.isPending} onClick={() => lastBody && send.mutate({ body: lastBody, k: key, n: 5 })}><Zap className="size-4" />5× concurrent</Button>
                <Button variant="danger" className="col-span-2" disabled={!lastBody || send.isPending} onClick={() => lastBody && send.mutate({ body: { ...lastBody, amount: (Number(lastBody.amount) + 1).toFixed(2) }, k: key })}>Same key, different amount → expect 422</Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Attempts" subtitle="HTTP result per request" right={attempts.length ? <Button size="sm" variant="ghost" onClick={() => setAttempts([])}>Clear</Button> : null} />
            <div className="divide-line max-h-[460px] divide-y overflow-auto">
              {!attempts.length && <div className="text-dim p-5 text-sm">No requests yet.</div>}
              {attempts.map((a, i) => (
                <div key={i} className="animate-in fade-in slide-in-from-top-1 flex items-center gap-3 px-5 py-3 text-sm">
                  <Mono className={cn("w-10 font-bold", a.httpStatus === 201 ? "text-ok" : a.httpStatus === 200 ? "text-cyan" : "text-bad")}>{a.httpStatus || "ERR"}</Mono>
                  <div className="min-w-0 flex-1">
                    {a.payment ? (
                      <Link to={`/payments/${a.payment.id}`} className="hover:text-cyan flex items-center gap-2">
                        <StatusBadge status={a.payment.status} />{a.replay && <Badge tone="info">replay</Badge>}
                        <Mono className="text-dim truncate">{a.payment.id.slice(-8)}</Mono><ArrowRight className="size-3.5" />
                      </Link>
                    ) : <span className="text-bad">{a.error}</span>}
                  </div>
                  <Mono className="text-dim text-xs">{time(a.at)}</Mono>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
