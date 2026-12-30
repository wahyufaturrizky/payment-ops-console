/* Seed: accounts, proxy IDs, and ~24h of realistic history created through the real services. */
const prisma = require('../src/lib/prisma');
const payments = require('../src/services/payments');
const atm = require('../src/services/atm');
const { GL } = require('../src/config/constants');

const ACCOUNTS = [
  ['1001000001', 'Demo Customer One', 'CASA', '285000.00'],
  ['1001000002', 'Demo Customer Two', 'CASA', '242000.00'],
  ['1001000003', 'Demo Customer Three', 'CASA', '215500.00'],
  ['1001000004', 'Demo Business Account', 'CASA', '950000.00'],
  ['1001000005', 'Low Balance Demo', 'CASA', '120.00'],
  [GL.SUSPENSE, 'Payment suspense (in-flight / unknown)', 'GL', '0.00'],
  [GL.SCHEME_SETTLEMENT, 'Scheme settlement (net position)', 'GL', '0.00'],
  [GL.ATM_CASH, 'ATM cash', 'GL', '0.00'],
];

const PROXIES = [
  ['MOBILE', '15550100101', 'BNKAXXXX', 'Demo Bank A', '7001234501', 'Sample Payee One'],
  ['MOBILE', '15550100102', 'BNKBXXXX', 'Demo Bank B', '8800012345', 'Sample Payee Two'],
  ['NATIONAL_ID', 'DEMO-NID-001', 'BNKAXXXX', 'Demo Bank A', '7001239876', 'Sample Payee Three'],
  ['BUSINESS_REG', 'DEMO-REG-001', 'BNKCXXXX', 'Demo Bank C', '5512000001', 'Sample Corner Shop'],
  ['PASSPORT', 'DEMO-PP-001', 'BNKBXXXX', 'Demo Bank B', '8800099999', 'Sample Payee Four'],
  ['MOBILE', '15550100199', 'BNKCXXXX', 'Demo Bank C', '5512000666', 'Blocked Sanctions Test'],
];

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const CARD = '4111111111111111'; // Luhn-valid test PAN

async function main() {
  console.log('Resetting data...');
  await prisma.$transaction([
    prisma.atmMessage.deleteMany(), prisma.atmTransaction.deleteMany(),
    prisma.reconBreak.deleteMany(), prisma.reconRun.deleteMany(), prisma.settlementRecord.deleteMany(), prisma.schemeRecord.deleteMany(),
    prisma.ledgerEntry.deleteMany(), prisma.paymentEvent.deleteMany(), prisma.payment.deleteMany(),
    prisma.proxy.deleteMany(), prisma.account.deleteMany(),
  ]);

  await prisma.account.createMany({ data: ACCOUNTS.map(([accountNo, name, type, balance]) => ({ accountNo, name, type, balance })) });
  await prisma.proxy.createMany({ data: PROXIES.map(([type, value, bankCode, bankName, accountNo, name]) => ({ type, value, bankCode, bankName, accountNo, name })) });

  console.log('Creating payment history through the payment service...');
  const payers = ['1001000001', '1001000002', '1001000003', '1001000004'];
  const BUSINESS_ACCOUNT = '1001000004'; // the only one that can cover RTGS amounts, so random history never empties a demo account
  const goodProxies = PROXIES.filter((p) => !/Blocked/.test(p[5]));
  for (let i = 0; i < 70; i++) {
    const rail = i % 10 === 0 ? 'BATCH' : i % 13 === 0 ? 'RTGS' : 'INSTANT';
    const amount = rail === 'RTGS' ? (20000 + Math.random() * 80000).toFixed(2) : (10 + Math.random() * 2500).toFixed(2);
    const body = rail === 'INSTANT' && i % 3 !== 0
      ? (() => { const p = pick(goodProxies); return { rail, proxyType: p[0], proxyValue: p[1] }; })()
      : { rail, creditorAccount: `55${String(10000000 + i)}`, creditorBank: pick(['BNKAXXXX', 'BNKBXXXX', 'BNKCXXXX']), creditorName: pick(['Sample Builder', 'Sample Trader', 'Sample School', 'Sample Clinic']) };
    const { payment } = await payments.create({
      idempotencyKey: `seed-${Date.now()}-${i}`,
      body: { ...body, amount, debitAccountNo: rail === 'RTGS' ? BUSINESS_ACCOUNT : pick(payers), reference: pick(['Invoice', 'Rent', 'Payroll', 'Supplier', 'Family', 'Tuition']) + ` #${1000 + i}`, scenario: 'AUTO' },
      actor: 'seed',
      fast: true,
    });
    // spread history across the last 24h (same day) so charts have shape
    const back = Math.floor(Math.random() * 20 * 3600 * 1000);
    const at = new Date(Math.max(new Date(new Date().toISOString().slice(0, 10)).getTime() + 60000, Date.now() - back));
    await prisma.payment.update({ where: { id: payment.id }, data: { createdAt: at, sentAt: payment.sentAt ? at : null, completedAt: payment.completedAt ? new Date(at.getTime() + 400 + Math.random() * 1600) : null } });
    await prisma.paymentEvent.updateMany({ where: { paymentId: payment.id }, data: { createdAt: at } });
  }
  await payments.runBatchCycle({ fast: true });

  console.log('Creating timed-out payments (UNKNOWN) to investigate in the demo...');
  for (const [i, proxy] of [[1, '15550100101'], [2, '15550100102'], [3, 'DEMO-NID-001']].entries()) {
    await payments.create({
      idempotencyKey: `seed-timeout-${Date.now()}-${i}`,
      body: { rail: 'INSTANT', proxyType: proxy[1].startsWith('DEMO-NID') ? 'NATIONAL_ID' : 'MOBILE', proxyValue: proxy[1], amount: (300 + i * 175.5).toFixed(2), debitAccountNo: '1001000001', reference: `Timeout demo #${i + 1}`, scenario: 'TIMEOUT' },
      actor: 'seed',
      fast: true,
    });
  }

  console.log('Creating ATM history...');
  for (let i = 0; i < 24; i++) {
    await atm.withdraw({ pan: CARD, accountNo: pick(payers), terminalId: pick(['ATM00042', 'ATM00107', 'ATM00311']), amount: String(pick([50, 100, 200, 300, 500])), scenario: 'AUTO' });
  }
  await atm.withdraw({ pan: CARD, accountNo: '1001000002', terminalId: 'ATM00107', amount: '200', scenario: 'NO_CASH_NO_REVERSAL' });

  const counts = await prisma.payment.groupBy({ by: ['status'], _count: true });
  console.log('Payments by status:', Object.fromEntries(counts.map((c) => [c.status, c._count])));
  console.log('Seed done.');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
