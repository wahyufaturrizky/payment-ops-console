/* End-to-end smoke test against a running API: node scripts/smoke.js [baseUrl] */
const BASE = process.argv[2] || 'http://localhost:4000/api';
let failed = 0;
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
};
const check = (name, ok, extra = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${extra ? `  ${extra}` : ''}`); if (!ok) failed++; };

(async () => {
  check('health', (await call('GET', '/health')).body?.status === 'UP');

  const key = `smoke-${Date.now()}`;
  const body = { rail: 'INSTANT', proxyType: 'MOBILE', proxyValue: '15550100101', amount: '125.50', debitAccountNo: '1001000004', reference: 'smoke', scenario: 'ACCEPT' };
  const a = await call('POST', '/payments', body, { 'Idempotency-Key': key });
  check('create instant payment → 201 ACCEPTED', a.status === 201 && a.body.payment.status === 'ACCEPTED', a.body?.payment?.endToEndId);
  const b = await call('POST', '/payments', body, { 'Idempotency-Key': key });
  check('retry same key → 200 replay, same id', b.status === 200 && b.body.replay && b.body.payment.id === a.body.payment.id);
  const c = await call('POST', '/payments', { ...body, amount: '999.00' }, { 'Idempotency-Key': key });
  check('same key, different body → 422', c.status === 422 && c.body.error.code === 'IDEMPOTENCY_KEY_REUSED');
  check('missing key → 400', (await call('POST', '/payments', body)).status === 400);

  const t = await call('POST', '/payments', { ...body, scenario: 'TIMEOUT' }, { 'Idempotency-Key': `${key}-t` });
  check('timeout → UNKNOWN', t.body.payment?.status === 'UNKNOWN');
  const rs = await call('POST', `/payments/${t.body.payment.id}/resend`);
  check('resend on UNKNOWN blocked → 409', rs.status === 409 && rs.body.error.code === 'RESEND_BLOCKED');
  const se = await call('POST', `/payments/${t.body.payment.id}/status-enquiry`, {}, { 'X-User': 'ops.maker' });
  check('status enquiry resolves UNKNOWN', ['ACCEPTED', 'REVERSED'].includes(se.body.status), `→ ${se.body.status}`);
  check('events include pacs.028', se.body.events.some((e) => e.message === 'pacs.028'));
  const ill = await call('POST', `/payments/${t.body.payment.id}/status-enquiry`);
  check('second enquiry on final state → 409', ill.status === 409);

  const rj = await call('POST', '/payments', { ...body, scenario: 'REJECT' }, { 'Idempotency-Key': `${key}-r` });
  check('scheme reject → REVERSED with credit back', rj.body.payment.status === 'REVERSED' && rj.body.payment.ledger.filter((l) => l.accountNo === '1001000004').length === 2);
  const nsf = await call('POST', '/payments', { ...body, debitAccountNo: '1001000005', amount: '5000.00' }, { 'Idempotency-Key': `${key}-n` });
  check('insufficient funds → REJECTED AM04, no ledger', nsf.body.payment.status === 'REJECTED' && nsf.body.payment.reasonCode === 'AM04' && nsf.body.payment.ledger.length === 0);
  const aml = await call('POST', '/payments', { ...body, proxyValue: '15550100199' }, { 'Idempotency-Key': `${key}-a` });
  check('sanctions hit → REJECTED RR04', aml.body.payment.reasonCode === 'RR04');
  check('unknown proxy ID → 404', (await call('POST', '/payments', { ...body, proxyValue: '15550100000' }, { 'Idempotency-Key': `${key}-p` })).status === 404);

  // concurrent duplicates with the same key: exactly one payment
  const k2 = `${key}-race`;
  const race = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/payments', body, { 'Idempotency-Key': k2 })));
  check('5 concurrent same-key requests → 1 payment', new Set(race.map((x) => x.body.payment?.id)).size === 1, race.map((x) => x.status).join(','));

  const batchPay = await call('POST', '/payments', { rail: 'BATCH', creditorAccount: '5500001234', creditorBank: 'BNKBXXXX', creditorName: 'Payroll Staff', amount: '3200.00', debitAccountNo: '1001000004' }, { 'Idempotency-Key': `${key}-batch` });
  check('batch payment waits in SENT', batchPay.body.payment.status === 'SENT');
  const cyc = await call('POST', '/scheme/batch-cycle');
  check('batch cycle processes it', cyc.body.batchSize >= 1, JSON.stringify(cyc.body));

  const run = await call('POST', '/recon/runs', { injectBreaks: true });
  check('recon run with injected breaks', run.status === 201 && run.body.breakCount >= 3, `matched=${run.body.matchedCount} breaks=${run.body.breakCount}`);
  const brk = run.body.breaks[0];
  const pr = await call('POST', `/recon/breaks/${brk.id}/propose`, { action: 'CHASE_SCHEME', notes: 'smoke' }, { 'X-User': 'ops.maker' });
  check('maker proposes', pr.body.status === 'PENDING_APPROVAL');
  const self = await call('POST', `/recon/breaks/${brk.id}/approve`, {}, { 'X-User': 'ops.maker' });
  check('maker cannot approve own → 403', self.status === 403 && self.body.error.code === 'FOUR_EYES');
  const ap = await call('POST', `/recon/breaks/${brk.id}/approve`, {}, { 'X-User': 'ops.checker' });
  check('checker approves → RESOLVED', ap.body.status === 'RESOLVED');

  const w = await call('POST', '/atm/withdrawals', { pan: '4111111111111111', accountNo: '1001000002', amount: '200', scenario: 'OK' });
  check('ATM withdrawal approved 00', w.body.responseCode === '00' && w.body.messages.some((m) => m.mti === '0210'));
  const tr = await call('POST', '/atm/withdrawals', { pan: '4111111111111111', accountNo: '1001000002', amount: '100', scenario: 'TIMEOUT_REVERSAL' });
  check('ATM timeout → 0420 reversal', tr.body.status === 'REVERSED' && tr.body.messages.some((m) => m.mti === '0420'));
  const sus = await call('POST', '/atm/withdrawals', { pan: '4111111111111111', accountNo: '1001000002', amount: '100', scenario: 'NO_CASH_NO_REVERSAL' });
  check('ATM debited but no cash → SUSPECT', sus.body.status === 'SUSPECT');
  const mr = await call('POST', `/atm/transactions/${sus.body.id}/reverse`, {}, { 'X-User': 'ops.lead' });
  check('manual reversal after EJ check', mr.body.status === 'REVERSED');
  check('bad PAN → 14', (await call('POST', '/atm/withdrawals', { pan: '4111111111111112', accountNo: '1001000002', amount: '100', scenario: 'OK' })).body.responseCode === '14');

  const d = await call('GET', '/dashboard/summary');
  check('dashboard summary', d.status === 200 && d.body.payments.total > 0, `success=${d.body.payments.successRate}% p50=${d.body.payments.latencyMs.p50}ms`);

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
