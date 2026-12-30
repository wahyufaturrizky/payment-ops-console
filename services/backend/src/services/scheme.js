const crypto = require('crypto');
const prisma = require('../lib/prisma');
const env = require('../config/env');

/**
 * Simulated scheme operator: an instant-payment scheme, an RTGS system or a batch clearing house.
 * It keeps its own truth in SchemeRecord. The hub only learns it through responses,
 * status enquiries and the end-of-day settlement report, exactly like the real world.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[crypto.randomInt(arr.length)];
const REJECT_REASONS = [
  ['AC01', 'Incorrect account number'],
  ['AC04', 'Closed account'],
  ['AG01', 'Transaction forbidden on this account'],
];

function decide(scenario) {
  if (scenario === 'ACCEPT') return 'ACSC';
  if (scenario === 'REJECT') return 'RJCT';
  if (scenario === 'TIMEOUT') return 'TIMEOUT';
  const r = Math.random();
  return r < 0.82 ? 'ACSC' : r < 0.9 ? 'RJCT' : 'TIMEOUT';
}

/** pacs.008 in, pacs.002 out (or nothing, if the response is lost). */
async function submit(payment, { scenario = 'AUTO', fast = false } = {}) {
  const outcome = decide(scenario);
  const latency = fast ? 0 : env.scheme.latencyMs * (0.5 + Math.random());

  if (outcome === 'TIMEOUT') {
    // The scheme may still have processed it: the response just never reached us.
    const hidden = Math.random();
    if (hidden < 0.65) await record(payment, 'ACSC');
    else if (hidden < 0.85) await record(payment, 'RJCT', pick(REJECT_REASONS)[0]);
    // else: never received by the scheme at all
    if (!fast) await sleep(env.scheme.timeoutMs);
    return { timeout: true };
  }

  const reason = outcome === 'RJCT' ? pick(REJECT_REASONS) : null;
  await record(payment, outcome, reason?.[0]);
  if (!fast) await sleep(latency);
  return { status: outcome, reasonCode: reason?.[0], reasonText: reason?.[1], latencyMs: Math.round(latency) };
}

const record = (payment, status, reasonCode) =>
  prisma.schemeRecord.upsert({
    where: { endToEndId: payment.endToEndId },
    create: { endToEndId: payment.endToEndId, amount: payment.amount, status, reasonCode },
    update: {},
  });

/** pacs.028 status enquiry by end-to-end id. */
async function statusEnquiry(endToEndId, { fast = false } = {}) {
  if (!fast) await sleep(env.scheme.latencyMs / 2);
  const r = await prisma.schemeRecord.findUnique({ where: { endToEndId } });
  if (!r) return { status: 'RJCT', reasonCode: 'NARR', reasonText: 'Transaction not found at scheme (never received)' };
  return { status: r.status, reasonCode: r.reasonCode, reasonText: r.status === 'ACSC' ? 'Accepted, settlement completed' : 'Rejected by beneficiary bank' };
}

module.exports = { submit, statusEnquiry, REJECT_REASONS };
