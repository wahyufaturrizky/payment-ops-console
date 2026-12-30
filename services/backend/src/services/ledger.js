const { conflict } = require('../utils/errors');
const { Decimal } = require('../utils/money');

/**
 * Double-entry posting. Every call must balance (sum of debits = sum of credits).
 * A CASA debit is conditional on available balance: the UPDATE ... WHERE balance >= amount
 * is atomic, so two concurrent debits can never overdraw the account.
 */
async function post(tx, entries, refs = {}) {
  const sum = (dir) => entries.filter((e) => e.direction === dir).reduce((a, e) => a.plus(e.amount), new Decimal(0));
  if (!sum('DEBIT').eq(sum('CREDIT'))) throw new Error('Unbalanced ledger posting');

  for (const e of entries) {
    if (e.direction === 'DEBIT' && e.checkFunds) {
      const r = await tx.account.updateMany({
        where: { accountNo: e.accountNo, balance: { gte: e.amount } },
        data: { balance: { decrement: e.amount } },
      });
      if (r.count === 0) throw conflict('INSUFFICIENT_FUNDS', `Insufficient funds in ${e.accountNo}`);
    } else {
      await tx.account.update({
        where: { accountNo: e.accountNo },
        data: { balance: e.direction === 'DEBIT' ? { decrement: e.amount } : { increment: e.amount } },
      });
    }
    await tx.ledgerEntry.create({
      data: {
        accountNo: e.accountNo,
        direction: e.direction,
        amount: e.amount,
        narrative: e.narrative,
        paymentId: refs.paymentId,
        atmTxnId: refs.atmTxnId,
      },
    });
  }
}

/** Convenience for the common two-leg move: debit `from`, credit `to`. */
const move = (tx, { from, to, amount, narrative, checkFunds = false }, refs) =>
  post(
    tx,
    [
      { accountNo: from, direction: 'DEBIT', amount, narrative, checkFunds },
      { accountNo: to, direction: 'CREDIT', amount, narrative },
    ],
    refs,
  );

module.exports = { post, move };
