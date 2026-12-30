export type Rail = "INSTANT" | "BATCH" | "RTGS";
export type PaymentStatus = "INITIATED" | "SENT" | "ACCEPTED" | "REJECTED" | "UNKNOWN" | "REVERSED";
export type ProxyType = "MOBILE" | "NATIONAL_ID" | "PASSPORT" | "BUSINESS_REG";

export interface PaymentEvent {
  id: string; paymentId: string; fromStatus: PaymentStatus | null; toStatus: PaymentStatus;
  message: string | null; detail: string; actor: string; createdAt: string;
  payment?: { endToEndId: string; rail: Rail; amount: string; creditorName: string };
}
export interface LedgerEntry {
  id: string; accountNo: string; direction: "DEBIT" | "CREDIT"; amount: string; narrative: string; createdAt: string;
}
export interface Payment {
  id: string; idempotencyKey: string; endToEndId: string; rail: Rail; status: PaymentStatus;
  debitAccountNo: string; creditorName: string; creditorAccount: string; creditorBank: string;
  proxyType: ProxyType | null; proxyValue: string | null; amount: string; currency: string;
  reference: string | null; scenario: string; reasonCode: string | null; reasonText: string | null;
  createdBy: string; createdAt: string; updatedAt: string; sentAt: string | null; completedAt: string | null;
  events?: PaymentEvent[]; ledger?: LedgerEntry[];
}
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
export interface Account { id: string; accountNo: string; name: string; type: "CASA" | "GL"; currency: string; balance: string }
export interface Proxy { id: string; type: ProxyType; value: string; bankCode: string; bankName: string; accountNo: string; name: string }

export type BreakType = "MISSING_IN_SETTLEMENT" | "MISSING_IN_LEDGER" | "AMOUNT_MISMATCH" | "STATUS_MISMATCH" | "DUPLICATE";
export interface ReconBreak {
  id: string; runId: string; txnRef: string; breakType: BreakType; ourAmount: string | null; theirAmount: string | null;
  ourStatus: string | null; theirStatus: string | null; status: "OPEN" | "PENDING_APPROVAL" | "RESOLVED";
  action: string | null; notes: string | null; proposedBy: string | null; approvedBy: string | null; createdAt: string;
  run?: { businessDate: string };
}
export interface ReconRun {
  id: string; businessDate: string; ledgerCount: number; settleCount: number; matchedCount: number; breakCount: number;
  injectedBreak: boolean; createdAt: string; breaks?: ReconBreak[]; injected?: { txnRef: string; kind: string }[];
}
export interface AtmMessage { id: string; mti: string; direction: string; fields: Record<string, string | null>; createdAt: string }
export interface AtmTxn {
  id: string; stan: string; rrn: string; terminalId: string; panMasked: string; accountNo: string; processingCode: string;
  amount: string; responseCode: string; responseText: string; authCode: string | null;
  status: "APPROVED" | "DECLINED" | "REVERSED" | "SUSPECT"; scenario: string; ejournal: string; createdAt: string; messages?: AtmMessage[];
}
export interface Summary {
  payments: {
    total: number; byStatus: Record<PaymentStatus, number>; successRate: number | null; acceptedVolume: string;
    latencyMs: { p50: number; p95: number };
    byRail: ({ rail: Rail; total: number } & Partial<Record<PaymentStatus, number>>)[];
    hourly: { hour: string; accepted: number; failed: number; pending: number }[];
    oldestUnknown: { id: string; endToEndId: string; createdAt: string; amount: string } | null;
  };
  suspenseBalance: string;
  recon: { openBreaks: number; pendingApproval: number; lastRun: ReconRun | null };
  atm: Record<"APPROVED" | "DECLINED" | "REVERSED" | "SUSPECT", number>;
}
export interface Meta {
  bank: { code: string; name: string }; limits: Record<string, number>; actors: string[];
  rails: Rail[]; proxyTypes: ProxyType[]; scenarios: string[]; atmScenarios: string[]; reconActions: string[];
  transitions: Record<PaymentStatus, PaymentStatus[]>; responseCodes: Record<string, string>;
}
export interface ApiErrorBody { error: { code: string; message: string; details?: unknown } }
