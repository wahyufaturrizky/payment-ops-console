const prisma = require('../lib/prisma');
const scheme = require('./scheme');
const ledger = require('./ledger');
const { transition, note } = require('./stateMachine');
const { AppError, badRequest, notFound, conflict } = require('../utils/errors');
const { parseAmount, fmt } = require('../utils/money');
const ids = require('../utils/ids');
const { GL, LIMITS, SANCTIONS_WATCHLIST, HUB_BANK } = require('../config/constants');
const bus = require('../lib/bus');

const RAILS = ['INSTANT', 'BATCH', 'RTGS'];
const PROXY_TYPES = ['MOBILE', 'NATIONAL_ID', 'PASSPORT', 'BUSINESS_REG'];
const SCENARIOS = ['AUTO', 'ACCEPT', 'REJECT', 'TIMEOUT'];

const withDetail = (id) =>
  prisma.payment.findUnique({
    where: { id },
    include: { events: { orderBy: { createdAt: 'asc' } }, ledger: { orderBy: { createdAt: 'asc' } } },
  });

function validate(body) {
  const errors = {};
  const rail = String(body.rail || 'INSTANT').toUpperCase();
  if (!RAILS.includes(rail)) errors.rail = `One of ${RAILS.join(', ')}`;
  const amount = parseAmount(body.amount);
  if (!amount) errors.amount = 'Positive amount with up to 2 decimals, e.g. "125.50"';
  if (!body.debitAccountNo) errors.debitAccountNo = 'Required';
  const scenario = String(body.scenario || 'AUTO').toUpperCase();
  if (!SCENARIOS.includes(scenario)) errors.scenario = `One of ${SCENARIOS.join(', ')}`;

  const useProxy = !!body.proxyValue;
  if (useProxy) {
    if (rail !== 'INSTANT') errors.proxyValue = 'Proxy ID addressing is only for INSTANT';
    if (!PROXY_TYPES.includes(body.proxyType)) errors.proxyType = `One of ${PROXY_TYPES.join(', ')}`;
  } else {
    if (!body.creditorAccount) errors.creditorAccount = 'Required when no proxy ID is given';
    if (!body.creditorBank) errors.creditorBank = 'Required when no proxy ID is given';
    if (!body.creditorName) errors.creditorName = 'Required when no proxy ID is given';
  }
  if (Object.keys(errors).length) throw badRequest('Invalid payment request', errors);

  return {
    rail,
    amount: fmt(amount),
    debitAccountNo: String(body.debitAccountNo),
    proxyType: useProxy ? body.proxyType : null,
    proxyValue: useProxy ? String(body.proxyValue).trim() : null,
    creditorAccount: useProxy ? null : String(body.creditorAccount),
    creditorBank: useProxy ? null : String(body.creditorBank),
    creditorName: useProxy ? null : String(body.creditorName),
    reference: body.reference ? String(body.reference).slice(0, 140) : null,
    scenario,
  };
}

/**
 * POST /payments. Idempotent on the Idempotency-Key header:
 *  - same key + same body  -> the original payment is returned (no second debit)
 *  - same key + other body -> 422, the key was reused for a different payment
 */
async function create({ idempotencyKey, body, actor = 'ops.demo', fast = false }) {
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
    throw badRequest('Idempotency-Key header is required (8-100 chars)');
  }
  const req = validate(body);
  const hash = ids.requestHash(req);

  const existing = await prisma.payment.findUnique({ where: { idempotencyKey } });
  if (existing) return replay(existing, hash);

  // Resolve the creditor (proxy ID lookup)
  let creditor;
  if (req.proxyValue) {
    const p = await prisma.proxy.findUnique({ where: { type_value: { type: req.proxyType, value: req.proxyValue } } });
    if (!p) throw new AppError(404, 'PROXY_NOT_FOUND', `No proxy ID registered for ${req.proxyType} ${req.proxyValue}`);
    creditor = { creditorName: p.name, creditorAccount: p.accountNo, creditorBank: p.bankCode };
  } else {
    creditor = { creditorName: req.creditorName, creditorAccount: req.creditorAccount, creditorBank: req.creditorBank };
  }

  const debitor = await prisma.account.findUnique({ where: { accountNo: req.debitAccountNo } });
  if (!debitor || debitor.type !== 'CASA') throw notFound(`Debit account ${req.debitAccountNo}`);

  let payment;
  try {
    payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          idempotencyKey,
          requestHash: hash,
          endToEndId: ids.endToEndId(),
          rail: req.rail,
          debitAccountNo: req.debitAccountNo,
          ...creditor,
          proxyType: req.proxyType,
          proxyValue: req.proxyValue,
          amount: req.amount,
          reference: req.reference,
          scenario: req.scenario,
          createdBy: actor,
        },
      });
      await tx.paymentEvent.create({
        data: { paymentId: p.id, toStatus: 'INITIATED', message: 'pain.001', detail: `Payment received from channel. Idempotency-Key ${idempotencyKey}`, actor },
      });
      return p;
    });
  } catch (e) {
    // Two concurrent requests with the same key: the unique constraint is the final guard
    if (e.code === 'P2002') return replay(await prisma.payment.findUnique({ where: { idempotencyKey } }), hash);
    throw e;
  }
  bus.emit('payment', { id: payment.id, status: payment.status });

  // 1. Pre-send checks: limit, sanctions, funds
  const reject = async (code, text) => {
    await prisma.$transaction((tx) => transition(tx, payment, 'REJECTED', { message: 'pacs.002', detail: `Rejected before send: ${text}`, actor: 'checks', data: { reasonCode: code, reasonText: text, completedAt: new Date() } }));
    return { payment: await withDetail(payment.id), replay: false };
  };
  if (req.rail === 'INSTANT' && Number(req.amount) > LIMITS.INSTANT_PER_TXN) return reject('AM02', `Exceeds instant-payment per-transaction limit (demo config USD ${LIMITS.INSTANT_PER_TXN})`);
  if (SANCTIONS_WATCHLIST.some((re) => re.test(creditor.creditorName))) return reject('RR04', 'Sanctions / AML screening hit, referred to compliance');

  // 2. Debit payer into suspense and send pacs.008 in one atomic step
  try {
    payment = await prisma.$transaction(async (tx) => {
      await ledger.move(tx, { from: req.debitAccountNo, to: GL.SUSPENSE, amount: req.amount, narrative: `${req.rail} ${payment.endToEndId} debit payer`, checkFunds: true }, { paymentId: payment.id });
      return transition(tx, payment, 'SENT', { message: 'pacs.008', detail: `Payer debited, funds in suspense. Sent to ${req.rail === 'BATCH' ? 'batch clearing (next cycle)' : 'scheme'}`, data: { sentAt: new Date() } });
    });
  } catch (e) {
    if (e.code === 'INSUFFICIENT_FUNDS') return reject('AM04', 'Insufficient funds');
    throw e;
  }
  bus.emit('payment', { id: payment.id, status: payment.status });

  // 3. BATCH payments wait for the clearing cycle. Real-time rails wait for pacs.002.
  if (req.rail !== 'BATCH') {
    const res = await scheme.submit(payment, { scenario: req.scenario, fast });
    await applySchemeResponse(payment, res, { fast });
  }
  return { payment: await withDetail(payment.id), replay: false };
}

function replay(existing, hash) {
  if (existing.requestHash !== hash) {
    throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different payment request', { paymentId: existing.id });
  }
  return withDetail(existing.id).then((payment) => ({ payment, replay: true }));
}

/** Apply a pacs.002 (or the lack of one) to a SENT payment. */
async function applySchemeResponse(payment, res, { actor = 'scheme' } = {}) {
  await prisma.$transaction(async (tx) => {
    if (res.timeout) {
      await transition(tx, payment, 'UNKNOWN', {
        message: 'pacs.002 (missing)',
        detail: 'No response within timeout. Funds stay in suspense. Do NOT resend: run a status enquiry (pacs.028).',
        actor,
      });
    } else if (res.status === 'ACSC') {
      await ledger.move(tx, { from: GL.SUSPENSE, to: GL.SCHEME_SETTLEMENT, amount: payment.amount, narrative: `${payment.endToEndId} accepted, to scheme settlement` }, { paymentId: payment.id });
      await transition(tx, payment, 'ACCEPTED', { message: 'pacs.002 ACSC', detail: `Accepted by beneficiary bank${res.latencyMs != null ? ` in ${res.latencyMs} ms` : ''}`, actor, data: { completedAt: new Date(), reasonCode: 'ACSC' } });
    } else {
      const p2 = await transition(tx, payment, 'REJECTED', { message: `pacs.002 RJCT ${res.reasonCode}`, detail: res.reasonText, actor, data: { reasonCode: res.reasonCode, reasonText: res.reasonText } });
      await reverse(tx, p2, 'Auto reversal after scheme rejection');
    }
  });
  bus.emit('payment', { id: payment.id });
}

async function reverse(tx, payment, why, actor = 'system') {
  await ledger.move(tx, { from: GL.SUSPENSE, to: payment.debitAccountNo, amount: payment.amount, narrative: `${payment.endToEndId} reversal: ${why}` }, { paymentId: payment.id });
  return transition(tx, payment, 'REVERSED', { message: 'pacs.004', detail: `${why}. Payer credited back.`, actor, data: { completedAt: new Date() } });
}

/** POST /payments/:id/status-enquiry: resolve an UNKNOWN (or stuck SENT) payment. */
async function statusEnquiry(id, { actor = 'ops.demo', fast = false } = {}) {
  let p = await prisma.payment.findUnique({ where: { id } });
  if (!p) throw notFound('Payment');
  if (!['UNKNOWN', 'SENT'].includes(p.status)) throw conflict('NOT_PENDING', `Status enquiry only applies to UNKNOWN or SENT payments (this one is ${p.status})`);
  if (p.rail === 'BATCH' && p.status === 'SENT') throw conflict('BATCH_PENDING', 'Batch payment is waiting for the next clearing cycle');

  if (p.status === 'SENT') {
    p = await prisma.$transaction((tx) => transition(tx, p, 'UNKNOWN', { message: 'timeout', detail: 'Marked UNKNOWN by operator before enquiry', actor }));
  }
  const res = await scheme.statusEnquiry(p.endToEndId, { fast });
  await prisma.$transaction(async (tx) => {
    await note(tx, p, { message: 'pacs.028', detail: `Status enquiry e2e=${p.endToEndId} → ${res.status}${res.reasonCode ? ` (${res.reasonCode})` : ''}: ${res.reasonText}`, actor });
    if (res.status === 'ACSC') {
      await ledger.move(tx, { from: GL.SUSPENSE, to: GL.SCHEME_SETTLEMENT, amount: p.amount, narrative: `${p.endToEndId} confirmed by enquiry` }, { paymentId: p.id });
      await transition(tx, p, 'ACCEPTED', { message: 'pacs.002 ACSC', detail: 'Confirmed accepted via status enquiry. No resend needed.', actor, data: { completedAt: new Date(), reasonCode: 'ACSC' } });
    } else {
      await reverse(tx, { ...p, reasonCode: res.reasonCode }, `Scheme says ${res.reasonText}`, actor);
    }
  });
  bus.emit('payment', { id });
  return withDetail(id);
}

/** POST /payments/:id/resend: deliberately refused for anything that might already be paid. */
async function resend(id) {
  const p = await prisma.payment.findUnique({ where: { id } });
  if (!p) throw notFound('Payment');
  throw conflict(
    'RESEND_BLOCKED',
    p.status === 'UNKNOWN'
      ? 'Resend blocked: status is UNKNOWN, the scheme may already have paid. Run a status enquiry first.'
      : `Resend blocked: payment is ${p.status}. Create a new payment with a new Idempotency-Key if needed.`,
  );
}

/** Batch clearing cycle: process every SENT batch payment together. */
async function runBatchCycle({ fast = false } = {}) {
  const batch = await prisma.payment.findMany({ where: { rail: 'BATCH', status: 'SENT' }, orderBy: { sentAt: 'asc' } });
  const results = { batchSize: batch.length, accepted: 0, rejected: 0 };
  for (const p of batch) {
    const res = await scheme.submit(p, { scenario: p.scenario === 'TIMEOUT' ? 'AUTO' : p.scenario, fast: true });
    const r = res.timeout ? { status: 'ACSC' } : res; // batch files get an ack file, no timeouts
    await applySchemeResponse(p, r, { actor: 'batch-cycle' });
    r.status === 'ACSC' ? results.accepted++ : results.rejected++;
  }
  if (!fast && batch.length) bus.emit('payment', { batch: true });
  return results;
}

async function list({ status, rail, q, page = 1, pageSize = 25 }) {
  const where = {};
  if (status) where.status = status;
  if (rail) where.rail = rail;
  if (q) {
    where.OR = [
      { endToEndId: { contains: q, mode: 'insensitive' } },
      { idempotencyKey: { contains: q, mode: 'insensitive' } },
      { creditorName: { contains: q, mode: 'insensitive' } },
      { reference: { contains: q, mode: 'insensitive' } },
      { debitAccountNo: { contains: q } },
    ];
  }
  const take = Math.min(100, Math.max(1, Number(pageSize) || 25));
  const skip = (Math.max(1, Number(page) || 1) - 1) * take;
  const [items, total] = await Promise.all([
    prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip }),
    prisma.payment.count({ where }),
  ]);
  return { items, total, page: Number(page) || 1, pageSize: take };
}

async function get(id) {
  const p = await withDetail(id);
  if (!p) throw notFound('Payment');
  return p;
}

module.exports = { create, statusEnquiry, resend, runBatchCycle, list, get, RAILS, PROXY_TYPES, SCENARIOS, HUB_BANK };
