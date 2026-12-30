const crypto = require('crypto');
const prisma = require('../lib/prisma');
const ledger = require('./ledger');
const luhn = require('../utils/luhn');
const ids = require('../utils/ids');
const { parseAmount } = require('../utils/money');
const { badRequest, notFound, conflict } = require('../utils/errors');
const { GL, LIMITS } = require('../config/constants');
const bus = require('../lib/bus');

const SCENARIOS = ['AUTO', 'OK', 'ISSUER_DOWN', 'TIMEOUT_REVERSAL', 'NO_CASH_NO_REVERSAL'];
const RC = {
  '00': 'Approved',
  '13': 'Invalid amount',
  '14': 'Invalid card number',
  '51': 'Insufficient funds',
  '61': 'Exceeds withdrawal limit',
  '91': 'Issuer or switch inoperative',
};

const mask = (pan) => `${pan.slice(0, 6)}******${pan.slice(-4)}`;
const de4 = (amt) => String(Math.round(Number(amt) * 100)).padStart(12, '0');
const de7 = (d = new Date()) => d.toISOString().replace(/[-T:]/g, '').slice(4, 14); // MMDDhhmmss

function pickScenario(s) {
  if (s !== 'AUTO') return s;
  const r = Math.random();
  return r < 0.85 ? 'OK' : r < 0.93 ? 'TIMEOUT_REVERSAL' : 'NO_CASH_NO_REVERSAL';
}

/**
 * Simulated cash withdrawal through acquirer → switch → issuer with ISO 8583 messages.
 * Scenarios:
 *  OK                   cash dispensed, customer took it
 *  ISSUER_DOWN          issuer host unavailable → DE39 91
 *  TIMEOUT_REVERSAL     acquirer timed out waiting for 0210 → 0420 reversal → refunded
 *  NO_CASH_NO_REVERSAL  approved & debited, dispenser fault, reversal lost → "debited but no cash"
 */
async function withdraw({ pan, accountNo, terminalId = 'ATM00042', amount, scenario = 'AUTO' }) {
  const errors = {};
  const amt = parseAmount(amount);
  if (!amt) errors.amount = 'Positive amount';
  if (!pan) errors.pan = 'Required';
  if (!accountNo) errors.accountNo = 'Required';
  scenario = String(scenario).toUpperCase();
  if (!SCENARIOS.includes(scenario)) errors.scenario = `One of ${SCENARIOS.join(', ')}`;
  if (Object.keys(errors).length) throw badRequest('Invalid withdrawal', errors);

  const sc = pickScenario(scenario);
  const stan = ids.stan();
  const rrn = ids.rrn();
  const req = { 2: mask(pan), 3: '010000', 4: de4(amt), 7: de7(), 11: stan, 37: rrn, 41: terminalId, 42: 'HUB-ACQ-01', 49: '840', 52: '[encrypted PIN block]' };
  const msgs = [
    { mti: '0200', direction: 'ACQ→SW', fields: req },
    { mti: '0200', direction: 'SW→ISS', fields: req },
  ];

  // Issuer authorisation
  let rc = '00';
  const acct = await prisma.account.findUnique({ where: { accountNo } });
  if (sc === 'ISSUER_DOWN') rc = '91';
  else if (!luhn(pan) || !acct || acct.type !== 'CASA') rc = '14';
  else if (amt.mod(10).gt(0)) rc = '13';
  else if (amt.gt(LIMITS.ATM_PER_TXN)) rc = '61';
  else if (acct.balance.lt(amt)) rc = '51';

  const auth = rc === '00' ? ids.authCode() : null;
  const resp = { ...req, 38: auth, 39: rc };
  delete resp[52];
  msgs.push({ mti: '0210', direction: 'ISS→SW', fields: resp });

  let status = rc === '00' ? 'APPROVED' : 'DECLINED';
  let ejournal = rc === '00' ? 'CASH_TAKEN' : 'NONE';

  const txn = await prisma.$transaction(async (tx) => {
    const t = await tx.atmTransaction.create({
      data: { stan, rrn, terminalId, panMasked: mask(pan), accountNo, processingCode: '010000', amount: amt, responseCode: rc, authCode: auth, status, scenario: sc, ejournal },
    });
    if (rc === '00') {
      try {
        await ledger.move(tx, { from: accountNo, to: GL.ATM_CASH, amount: amt, narrative: `ATM ${terminalId} RRN ${rrn} withdrawal`, checkFunds: true }, { atmTxnId: t.id });
      } catch (e) {
        if (e.code !== 'INSUFFICIENT_FUNDS') throw e;
        await tx.atmTransaction.update({ where: { id: t.id }, data: { responseCode: '51', status: 'DECLINED', authCode: null, ejournal: 'NONE' } });
        rc = '51';
        status = 'DECLINED';
        msgs[2].fields = { ...resp, 38: null, 39: '51' };
      }
    }

    if (rc === '00' && sc === 'TIMEOUT_REVERSAL') {
      // The 0210 never reached the ATM in time: acquirer sends a reversal advice
      const rev = { ...req, 39: '68', 90: `0200${stan}${req[7]}` };
      delete rev[52];
      msgs.push({ mti: '0420', direction: 'ACQ→SW', fields: rev }, { mti: '0420', direction: 'SW→ISS', fields: rev });
      await ledger.move(tx, { from: GL.ATM_CASH, to: accountNo, amount: amt, narrative: `ATM ${terminalId} RRN ${rrn} 0420 reversal (timeout)` }, { atmTxnId: t.id });
      msgs.push({ mti: '0430', direction: 'ISS→SW', fields: { 11: stan, 37: rrn, 39: '00' } });
      status = 'REVERSED';
      ejournal = 'NOT_DISPENSED';
    } else if (rc === '00' && sc === 'NO_CASH_NO_REVERSAL') {
      msgs.push({ mti: '0210', direction: 'SW→ACQ', fields: resp });
      status = 'SUSPECT';
      ejournal = 'NOT_DISPENSED';
    } else {
      msgs.push({ mti: '0210', direction: 'SW→ACQ', fields: msgs[2].fields });
    }

    await tx.atmTransaction.update({ where: { id: t.id }, data: { status, ejournal } });
    await tx.atmMessage.createMany({ data: msgs.map((m, k) => ({ ...m, atmTxnId: t.id, createdAt: new Date(Date.now() + k) })) });
    return t;
  });

  bus.emit('atm', { id: txn.id });
  return get(txn.id);
}

/**
 * "Customer was debited but got no cash": after checking the Electronic Journal and
 * ATM balancing (cash surplus), the operator raises a manual 0420 and refunds.
 */
async function manualReversal(id, { actor = 'ops.demo' } = {}) {
  const t = await prisma.atmTransaction.findUnique({ where: { id } });
  if (!t) throw notFound('ATM transaction');
  if (t.status === 'REVERSED') throw conflict('ALREADY_REVERSED', 'Already reversed: the customer has their money back');
  if (t.status !== 'SUSPECT') throw conflict('NOT_SUSPECT', `Only SUSPECT transactions can be manually reversed (this one is ${t.status})`);
  if (t.ejournal !== 'NOT_DISPENSED') throw conflict('EJ_SHOWS_DISPENSED', 'Electronic Journal shows cash was taken: raise a dispute instead');

  await prisma.$transaction(async (tx) => {
    const r = await tx.atmTransaction.updateMany({ where: { id, status: 'SUSPECT' }, data: { status: 'REVERSED' } });
    if (r.count === 0) throw conflict('CONCURRENT_UPDATE', 'Transaction changed, reload');
    await ledger.move(tx, { from: GL.ATM_CASH, to: t.accountNo, amount: t.amount, narrative: `ATM ${t.terminalId} RRN ${t.rrn} manual reversal by ${actor} (EJ: not dispensed)` }, { atmTxnId: id });
    await tx.atmMessage.create({ data: { atmTxnId: id, mti: '0420', direction: 'OPS→ISS', fields: { 11: t.stan, 37: t.rrn, 39: '22', 90: `0200${t.stan}`, note: `Manual reversal by ${actor} after EJ check` } } });
  });
  bus.emit('atm', { id });
  return get(id);
}

async function get(id) {
  const t = await prisma.atmTransaction.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
  if (!t) throw notFound('ATM transaction');
  return { ...t, responseText: RC[t.responseCode] || 'Unknown' };
}

const list = async ({ status } = {}) =>
  (await prisma.atmTransaction.findMany({ where: status ? { status } : {}, orderBy: { createdAt: 'desc' }, take: 100 })).map((t) => ({ ...t, responseText: RC[t.responseCode] || 'Unknown' }));

module.exports = { withdraw, manualReversal, get, list, SCENARIOS, RC, mask };
