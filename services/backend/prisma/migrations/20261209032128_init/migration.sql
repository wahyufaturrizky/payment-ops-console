-- CreateEnum
CREATE TYPE "Rail" AS ENUM ('INSTANT', 'BATCH', 'RTGS');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('INITIATED', 'SENT', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'REVERSED');

-- CreateEnum
CREATE TYPE "ProxyType" AS ENUM ('MOBILE', 'NATIONAL_ID', 'PASSPORT', 'BUSINESS_REG');

-- CreateEnum
CREATE TYPE "LedgerDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "BreakType" AS ENUM ('MISSING_IN_SETTLEMENT', 'MISSING_IN_LEDGER', 'AMOUNT_MISMATCH', 'STATUS_MISMATCH', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "BreakStatus" AS ENUM ('OPEN', 'PENDING_APPROVAL', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AtmStatus" AS ENUM ('APPROVED', 'DECLINED', 'REVERSED', 'SUSPECT');

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'CASA',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "balance" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Proxy" (
    "id" TEXT NOT NULL,
    "type" "ProxyType" NOT NULL,
    "value" TEXT NOT NULL,
    "bankCode" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Proxy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "endToEndId" TEXT NOT NULL,
    "rail" "Rail" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'INITIATED',
    "debitAccountNo" TEXT NOT NULL,
    "creditorName" TEXT NOT NULL,
    "creditorAccount" TEXT NOT NULL,
    "creditorBank" TEXT NOT NULL,
    "proxyType" "ProxyType",
    "proxyValue" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "reference" TEXT,
    "scenario" TEXT NOT NULL DEFAULT 'AUTO',
    "reasonCode" TEXT,
    "reasonText" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'ops.demo',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "fromStatus" "PaymentStatus",
    "toStatus" "PaymentStatus" NOT NULL,
    "message" TEXT,
    "detail" TEXT NOT NULL,
    "actor" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL,
    "paymentId" TEXT,
    "atmTxnId" TEXT,
    "direction" "LedgerDirection" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "narrative" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchemeRecord" (
    "id" TEXT NOT NULL,
    "endToEndId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL,
    "reasonCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchemeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementRecord" (
    "id" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "txnRef" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SCHEME-SIM',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettlementRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconRun" (
    "id" TEXT NOT NULL,
    "businessDate" TEXT NOT NULL,
    "ledgerCount" INTEGER NOT NULL,
    "settleCount" INTEGER NOT NULL,
    "matchedCount" INTEGER NOT NULL,
    "breakCount" INTEGER NOT NULL,
    "injectedBreak" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconBreak" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "txnRef" TEXT NOT NULL,
    "breakType" "BreakType" NOT NULL,
    "ourAmount" DECIMAL(18,2),
    "theirAmount" DECIMAL(18,2),
    "ourStatus" TEXT,
    "theirStatus" TEXT,
    "status" "BreakStatus" NOT NULL DEFAULT 'OPEN',
    "action" TEXT,
    "notes" TEXT,
    "proposedBy" TEXT,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReconBreak_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtmTransaction" (
    "id" TEXT NOT NULL,
    "stan" TEXT NOT NULL,
    "rrn" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "panMasked" TEXT NOT NULL,
    "accountNo" TEXT NOT NULL,
    "processingCode" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "responseCode" TEXT NOT NULL,
    "authCode" TEXT,
    "status" "AtmStatus" NOT NULL,
    "scenario" TEXT NOT NULL,
    "ejournal" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtmTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtmMessage" (
    "id" TEXT NOT NULL,
    "atmTxnId" TEXT NOT NULL,
    "mti" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtmMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_accountNo_key" ON "Account"("accountNo");

-- CreateIndex
CREATE UNIQUE INDEX "Proxy_type_value_key" ON "Proxy"("type", "value");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_endToEndId_key" ON "Payment"("endToEndId");

-- CreateIndex
CREATE INDEX "Payment_status_idx" ON "Payment"("status");

-- CreateIndex
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_paymentId_createdAt_idx" ON "PaymentEvent"("paymentId", "createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_paymentId_idx" ON "LedgerEntry"("paymentId");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountNo_createdAt_idx" ON "LedgerEntry"("accountNo", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SchemeRecord_endToEndId_key" ON "SchemeRecord"("endToEndId");

-- CreateIndex
CREATE INDEX "SettlementRecord_businessDate_txnRef_idx" ON "SettlementRecord"("businessDate", "txnRef");

-- CreateIndex
CREATE INDEX "ReconBreak_status_idx" ON "ReconBreak"("status");

-- CreateIndex
CREATE UNIQUE INDEX "AtmTransaction_rrn_key" ON "AtmTransaction"("rrn");

-- AddForeignKey
ALTER TABLE "PaymentEvent" ADD CONSTRAINT "PaymentEvent_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_accountNo_fkey" FOREIGN KEY ("accountNo") REFERENCES "Account"("accountNo") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconBreak" ADD CONSTRAINT "ReconBreak_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ReconRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmMessage" ADD CONSTRAINT "AtmMessage_atmTxnId_fkey" FOREIGN KEY ("atmTxnId") REFERENCES "AtmTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
