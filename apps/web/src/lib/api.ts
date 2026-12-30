import axios, { AxiosError } from "axios";
import type { Account, ApiErrorBody, AtmTxn, Meta, Page, Payment, PaymentEvent, Proxy, ReconBreak, ReconRun, Summary } from "./types";

export const http = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? "/api", timeout: 15000 });

let currentUser = localStorage.getItem("ops.user") ?? "ops.maker";
export const setApiUser = (u: string) => { currentUser = u; localStorage.setItem("ops.user", u); };
export const getApiUser = () => currentUser;
http.interceptors.request.use((cfg) => { cfg.headers.set("X-User", currentUser); return cfg; });

export function errorMessage(e: unknown): string {
  const ax = e as AxiosError<ApiErrorBody>;
  return ax?.response?.data?.error?.message ?? ax?.message ?? "Request failed";
}
export function errorCode(e: unknown): string | undefined {
  return (e as AxiosError<ApiErrorBody>)?.response?.data?.error?.code;
}

const get = <T,>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T,>(url: string, body?: object, headers?: Record<string, string>) => http.post<T>(url, body ?? {}, { headers }).then((r) => r.data);

export interface CreatePaymentInput {
  rail: string; debitAccountNo: string; amount: string; reference?: string; scenario: string;
  proxyType?: string; proxyValue?: string; creditorAccount?: string; creditorBank?: string; creditorName?: string;
}

export const api = {
  health: () => get<{ status: string }>("/health"),
  meta: () => get<Meta>("/meta"),
  summary: () => get<Summary>("/dashboard/summary"),
  events: (limit = 30) => get<PaymentEvent[]>("/events", { limit }),
  accounts: () => get<Account[]>("/accounts"),
  proxies: () => get<Proxy[]>("/proxies"),
  lookupProxy: (type: string, value: string) => get<Proxy>("/proxies/lookup", { type, value }),
  payments: (q: { status?: string; rail?: string; q?: string; page?: number; pageSize?: number }) => get<Page<Payment>>("/payments", q),
  payment: (id: string) => get<Payment>(`/payments/${id}`),
  createPayment: async (key: string, body: CreatePaymentInput) => {
    const r = await http.post<{ replay: boolean; payment: Payment }>("/payments", body, { headers: { "Idempotency-Key": key } });
    return { ...r.data, httpStatus: r.status };
  },
  statusEnquiry: (id: string) => post<Payment>(`/payments/${id}/status-enquiry`),
  resend: (id: string) => post<Payment>(`/payments/${id}/resend`),
  batchCycle: () => post<{ batchSize: number; accepted: number; rejected: number }>("/scheme/batch-cycle"),
  sweep: () => post<{ flagged: number }>("/ops/sweep", { thresholdSeconds: 10 }),
  reconRuns: () => get<ReconRun[]>("/recon/runs"),
  reconRun: (id: string) => get<ReconRun>(`/recon/runs/${id}`),
  runRecon: (businessDate: string, injectBreaks: boolean) => post<ReconRun>("/recon/runs", { businessDate, injectBreaks }),
  breaks: (status?: string) => get<ReconBreak[]>("/recon/breaks", { status }),
  propose: (id: string, action: string, notes: string) => post<ReconBreak>(`/recon/breaks/${id}/propose`, { action, notes }),
  approve: (id: string) => post<ReconBreak>(`/recon/breaks/${id}/approve`),
  rejectProposal: (id: string) => post<ReconBreak>(`/recon/breaks/${id}/reject`),
  atmTxns: (status?: string) => get<AtmTxn[]>("/atm/transactions", { status }),
  atmTxn: (id: string) => get<AtmTxn>(`/atm/transactions/${id}`),
  withdraw: (body: { pan: string; accountNo: string; terminalId: string; amount: string; scenario: string }) => post<AtmTxn>("/atm/withdrawals", body),
  atmReverse: (id: string) => post<AtmTxn>(`/atm/transactions/${id}/reverse`),
};
