const { Router } = require('express');
const ah = require('../utils/async');
const prisma = require('../lib/prisma');
const payments = require('../services/payments');
const recon = require('../services/recon');
const atm = require('../services/atm');
const dashboard = require('../services/dashboard');
const sweeper = require('../services/sweeper');
const bus = require('../lib/bus');
const { TRANSITIONS } = require('../services/stateMachine');
const { HUB_BANK, LIMITS, ACTORS } = require('../config/constants');

const r = Router();

/* ---------- meta ---------- */
r.get('/health', ah(async (req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: 'UP', db: 'UP', time: new Date().toISOString() });
}));

r.get('/meta', (req, res) =>
  res.json({ bank: HUB_BANK, limits: LIMITS, actors: ACTORS, rails: payments.RAILS, proxyTypes: payments.PROXY_TYPES, scenarios: payments.SCENARIOS, atmScenarios: atm.SCENARIOS, reconActions: recon.ACTIONS, transitions: TRANSITIONS, responseCodes: atm.RC }),
);

/* ---------- live stream (Server-Sent Events) ---------- */
r.get('/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write(': connected\n\n'); // a proxy may hold the headers back until the first bytes arrive
  const send = (type) => (data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const handlers = { payment: send('payment'), recon: send('recon'), atm: send('atm') };
  Object.entries(handlers).forEach(([k, h]) => bus.on(k, h));
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    Object.entries(handlers).forEach(([k, h]) => bus.off(k, h));
  });
});

/* ---------- reference data ---------- */
r.get('/accounts', ah(async (req, res) => res.json(await prisma.account.findMany({ orderBy: [{ type: 'desc' }, { accountNo: 'asc' }] }))));
r.get('/proxies', ah(async (req, res) => res.json(await prisma.proxy.findMany({ orderBy: { name: 'asc' } }))));
r.get('/proxies/lookup', ah(async (req, res) => {
  const p = await prisma.proxy.findUnique({ where: { type_value: { type: String(req.query.type), value: String(req.query.value) } } });
  if (!p) return res.status(404).json({ error: { code: 'PROXY_NOT_FOUND', message: 'No proxy ID registered' } });
  // Return a masked name, like a real proxy lookup confirmation screen
  res.json({ ...p, name: p.name.replace(/(\w{2})\w+/g, '$1***'), fullName: undefined, accountNo: `****${p.accountNo.slice(-4)}` });
}));

/* ---------- payments ---------- */
r.get('/payments', ah(async (req, res) => res.json(await payments.list(req.query))));
r.post('/payments', ah(async (req, res) => {
  const { payment, replay } = await payments.create({ idempotencyKey: req.get('Idempotency-Key'), body: req.body || {}, actor: req.actor });
  res.set('Idempotent-Replay', String(replay));
  res.status(replay ? 200 : 201).json({ replay, payment });
}));
r.get('/payments/:id', ah(async (req, res) => res.json(await payments.get(req.params.id))));
r.post('/payments/:id/status-enquiry', ah(async (req, res) => res.json(await payments.statusEnquiry(req.params.id, { actor: req.actor }))));
r.post('/payments/:id/resend', ah(async (req, res) => res.json(await payments.resend(req.params.id))));

r.post('/scheme/batch-cycle', ah(async (req, res) => res.json(await payments.runBatchCycle())));
r.post('/ops/sweep', ah(async (req, res) => res.json({ flagged: await sweeper.sweep(Number(req.body?.thresholdSeconds) || undefined) })));

/* ---------- reconciliation ---------- */
r.get('/recon/runs', ah(async (req, res) => res.json(await recon.listRuns())));
r.post('/recon/runs', ah(async (req, res) => res.status(201).json(await recon.run({ businessDate: req.body?.businessDate, injectBreaks: !!req.body?.injectBreaks }))));
r.get('/recon/runs/:id', ah(async (req, res) => res.json(await recon.getRun(req.params.id))));
r.get('/recon/breaks', ah(async (req, res) => res.json(await recon.listBreaks(req.query))));
r.post('/recon/breaks/:id/propose', ah(async (req, res) => res.json(await recon.propose(req.params.id, { ...req.body, actor: req.actor }))));
r.post('/recon/breaks/:id/approve', ah(async (req, res) => res.json(await recon.approve(req.params.id, { actor: req.actor }))));
r.post('/recon/breaks/:id/reject', ah(async (req, res) => res.json(await recon.rejectProposal(req.params.id, { actor: req.actor }))));

/* ---------- ATM ---------- */
r.get('/atm/transactions', ah(async (req, res) => res.json(await atm.list(req.query))));
r.get('/atm/transactions/:id', ah(async (req, res) => res.json(await atm.get(req.params.id))));
r.post('/atm/withdrawals', ah(async (req, res) => res.status(201).json(await atm.withdraw(req.body || {}))));
r.post('/atm/transactions/:id/reverse', ah(async (req, res) => res.json(await atm.manualReversal(req.params.id, { actor: req.actor }))));

/* ---------- dashboard ---------- */
r.get('/dashboard/summary', ah(async (req, res) => res.json(await dashboard.summary())));
r.get('/events', ah(async (req, res) => res.json(await dashboard.recentEvents(req.query.limit))));

module.exports = r;
