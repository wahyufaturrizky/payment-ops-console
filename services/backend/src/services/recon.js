const crypto = require('crypto');
const prisma = require('../lib/prisma');
const { AppError, badRequest, notFound, conflict } = require('../utils/errors');
const ids = require('../utils/ids');
const bus = require('../lib/bus');

const today = () => new Date().toISOString().slice(0, 10);
const ACTIONS = ['CREDIT_CUSTOMER', 'CHASE_SCHEME', 'RAISE_DISPUTE', 'MANUAL_MATCH', 'WRITE_OFF'];

/**
 * Build the scheme's settlement report for a business date from what the scheme really
 * processed (SchemeRecord ACSC). Optionally inject the classic breaks seen in production.
 */
async function generateSettlement(businessDate, injectBreaks) {
  const start = new Date(`${businessDate}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 86400000);
  const recs = await prisma.schemeRecord.findMany({ where: { status: 'ACSC', createdAt: { gte: start, lt: end } }, orderBy: { createdAt: 'asc' } });

  let rows = recs.map((r) => ({ businessDate, txnRef: r.endToEndId, amount: r.amount, status: 'ACSC' }));
  const injected = [];
  if (injectBreaks && rows.length >= 4) {
    const i = () => crypto.randomInt(rows.length);
    const a = i();
    rows[a] = { ...rows[a], amount: rows[a].amount.plus(10) };
    injected.push({ txnRef: rows[a].txnRef, kind: 'AMOUNT_MISMATCH (+10.00)' });
    const d = (a + 1) % rows.length;
    injected.push({ txnRef: rows[d].txnRef, kind: 'MISSING_IN_SETTLEMENT (dropped)' });
    const dup = rows[(a + 2) % rows.length];
    injected.push({ txnRef: dup.txnRef, kind: 'DUPLICATE' });
    rows = rows.filter((_, k) => k !== d);
    rows.push({ ...dup });
    const phantom = ids.endToEndId(start).replace('HUBBXXXX', 'OTHRXXXX');
    rows.push({ businessDate, txnRef: phantom, amount: '777.00', status: 'ACSC' });
    injected.push({ txnRef: phantom, kind: 'MISSING_IN_LEDGER (phantom)' });
  }

  await prisma.$transaction([
    prisma.settlementRecord.deleteMany({ where: { businessDate } }),
    prisma.settlementRecord.createMany({ data: rows }),
  ]);
  return { count: rows.length, injected };
}

/**
 * Two-sided match of our payment records against the scheme settlement report.
 * A FULL OUTER JOIN, so records missing on either side show up.
 */
const MATCH_SQL = `
WITH ours AS (
  SELECT "endToEndId" AS ref, amount, status::text AS status
  FROM "Payment"
  WHERE "sentAt" IS NOT NULL AND to_char("sentAt", 'YYYY-MM-DD') = $1
),
theirs AS (
  SELECT "txnRef" AS ref, SUM(amount) AS amount, COUNT(*)::int AS cnt, MAX(status) AS status
  FROM "SettlementRecord" WHERE "businessDate" = $1
  GROUP BY "txnRef"
)
SELECT COALESCE(o.ref, t.ref) AS ref,
       o.amount AS our_amount, t.amount AS their_amount,
       o.status AS our_status, t.status AS their_status, t.cnt,
       CASE
         WHEN t.cnt > 1                         THEN 'DUPLICATE'
         WHEN o.ref IS NULL                     THEN 'MISSING_IN_LEDGER'
         WHEN t.ref IS NULL AND o.status = 'ACCEPTED' THEN 'MISSING_IN_SETTLEMENT'
         WHEN t.ref IS NULL                     THEN NULL
         WHEN o.status <> 'ACCEPTED'            THEN 'STATUS_MISMATCH'
         WHEN o.amount <> t.amount              THEN 'AMOUNT_MISMATCH'
         ELSE NULL
       END AS break_type
FROM ours o
FULL OUTER JOIN theirs t ON t.ref = o.ref`;

async function run({ businessDate = today(), injectBreaks = false } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) throw badRequest('businessDate must be YYYY-MM-DD');
  const settlement = await generateSettlement(businessDate, injectBreaks);
  const rows = await prisma.$queryRawUnsafe(MATCH_SQL, businessDate);

  const breaks = rows.filter((r) => r.break_type);
  const ledgerCount = rows.filter((r) => r.our_status).length;
  const matched = rows.filter((r) => !r.break_type && r.our_status && r.their_status).length;

  const runRec = await prisma.reconRun.create({
    data: {
      businessDate,
      ledgerCount,
      settleCount: settlement.count,
      matchedCount: matched,
      breakCount: breaks.length,
      injectedBreak: !!injectBreaks,
      breaks: {
        create: breaks.map((b) => ({
          txnRef: b.ref,
          breakType: b.break_type,
          ourAmount: b.our_amount,
          theirAmount: b.their_amount,
          ourStatus: b.our_status,
          theirStatus: b.their_status ? `${b.their_status}${b.cnt > 1 ? ` ×${b.cnt}` : ''}` : null,
        })),
      },
    },
    include: { breaks: true },
  });
  bus.emit('recon', { id: runRec.id });
  return { ...runRec, injected: settlement.injected };
}

const listRuns = () => prisma.reconRun.findMany({ orderBy: { createdAt: 'desc' }, take: 30 });

async function getRun(id) {
  const r = await prisma.reconRun.findUnique({ where: { id }, include: { breaks: { orderBy: { breakType: 'asc' } } } });
  if (!r) throw notFound('Recon run');
  return r;
}

const listBreaks = ({ status }) =>
  prisma.reconBreak.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 200, include: { run: { select: { businessDate: true } } } });

/** Maker: propose a correcting action. */
async function propose(id, { action, notes, actor }) {
  if (!ACTIONS.includes(action)) throw badRequest(`action must be one of ${ACTIONS.join(', ')}`);
  const b = await prisma.reconBreak.findUnique({ where: { id } });
  if (!b) throw notFound('Break');
  if (b.status !== 'OPEN') throw conflict('NOT_OPEN', `Break is ${b.status}`);
  const r = await prisma.reconBreak.update({ where: { id }, data: { status: 'PENDING_APPROVAL', action, notes, proposedBy: actor } });
  bus.emit('recon', { id: b.runId });
  return r;
}

/** Checker: approve. Four-eyes: the checker can never be the maker. */
async function approve(id, { actor }) {
  const b = await prisma.reconBreak.findUnique({ where: { id } });
  if (!b) throw notFound('Break');
  if (b.status !== 'PENDING_APPROVAL') throw conflict('NOT_PENDING', `Break is ${b.status}`);
  if (b.proposedBy === actor) throw new AppError(403, 'FOUR_EYES', 'Maker and checker must be different people');
  const r = await prisma.reconBreak.update({ where: { id }, data: { status: 'RESOLVED', approvedBy: actor } });
  bus.emit('recon', { id: b.runId });
  return r;
}

async function rejectProposal(id, { actor }) {
  const b = await prisma.reconBreak.findUnique({ where: { id } });
  if (!b) throw notFound('Break');
  if (b.status !== 'PENDING_APPROVAL') throw conflict('NOT_PENDING', `Break is ${b.status}`);
  if (b.proposedBy === actor) throw new AppError(403, 'FOUR_EYES', 'Maker cannot reject their own proposal; ask a checker');
  return prisma.reconBreak.update({ where: { id }, data: { status: 'OPEN', notes: `${b.notes || ''}\n[returned by ${actor}]`.trim(), action: null, proposedBy: null } });
}

module.exports = { run, listRuns, getRun, listBreaks, propose, approve, rejectProposal, ACTIONS, MATCH_SQL };
