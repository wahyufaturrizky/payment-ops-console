const { conflict } = require('../utils/errors');

/**
 * The only legal payment state transitions.
 *   INITIATED -> SENT | REJECTED (failed pre-checks, never debited)
 *   SENT      -> ACCEPTED | REJECTED | UNKNOWN (timeout)
 *   UNKNOWN   -> ACCEPTED | REVERSED (resolved by status enquiry)
 *   REJECTED  -> REVERSED (scheme rejected after debit: credit back)
 */
const TRANSITIONS = {
  INITIATED: ['SENT', 'REJECTED'],
  SENT: ['ACCEPTED', 'REJECTED', 'UNKNOWN'],
  UNKNOWN: ['ACCEPTED', 'REVERSED'],
  REJECTED: ['REVERSED'],
  ACCEPTED: [],
  REVERSED: [],
};

const FINAL = ['ACCEPTED', 'REVERSED'];

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

/**
 * Move a payment to a new state inside a DB transaction, with optimistic locking on the
 * current status, and write the audit event in the same transaction.
 */
async function transition(tx, payment, to, { message, detail, actor = 'system', data = {} }) {
  const from = payment.status;
  if (!canTransition(from, to)) {
    throw conflict('ILLEGAL_TRANSITION', `Illegal transition ${from} -> ${to}`, { from, to, allowed: TRANSITIONS[from] });
  }
  const r = await tx.payment.updateMany({ where: { id: payment.id, status: from }, data: { status: to, ...data } });
  if (r.count === 0) throw conflict('CONCURRENT_UPDATE', 'Payment was updated by another process, reload and retry');
  await tx.paymentEvent.create({ data: { paymentId: payment.id, fromStatus: from, toStatus: to, message, detail, actor } });
  return { ...payment, status: to, ...data };
}

/** Audit an action that does not change state (e.g. a pacs.028 status enquiry). */
const note = (tx, payment, { message, detail, actor = 'system' }) =>
  tx.paymentEvent.create({ data: { paymentId: payment.id, fromStatus: payment.status, toStatus: payment.status, message, detail, actor } });

module.exports = { TRANSITIONS, FINAL, canTransition, transition, note };
