const prisma = require('../lib/prisma');
const { GL } = require('../config/constants');

async function summary() {
  const since = new Date(Date.now() - 24 * 3600 * 1000);

  const [byStatus, byRail, hourly, latency, suspense, openBreaks, pendingBreaks, lastRun, atmByStatus, oldestUnknown, volume] = await Promise.all([
    prisma.payment.groupBy({ by: ['status'], _count: true, _sum: { amount: true }, where: { createdAt: { gte: since } } }),
    prisma.payment.groupBy({ by: ['rail', 'status'], _count: true, where: { createdAt: { gte: since } } }),
    prisma.$queryRaw`
      SELECT to_char(date_trunc('hour', "createdAt"), 'YYYY-MM-DD"T"HH24:00:00"Z"') AS hour,
             COUNT(*) FILTER (WHERE status = 'ACCEPTED')::int AS accepted,
             COUNT(*) FILTER (WHERE status IN ('REJECTED','REVERSED'))::int AS failed,
             COUNT(*) FILTER (WHERE status IN ('UNKNOWN','SENT','INITIATED'))::int AS pending
      FROM "Payment" WHERE "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw`
      SELECT COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ("completedAt" - "sentAt")) * 1000), 0)::int AS p50,
             COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ("completedAt" - "sentAt")) * 1000), 0)::int AS p95
      FROM "Payment" WHERE status = 'ACCEPTED' AND rail <> 'BATCH' AND "createdAt" >= ${since} AND "completedAt" IS NOT NULL`,
    prisma.account.findUnique({ where: { accountNo: GL.SUSPENSE } }),
    prisma.reconBreak.count({ where: { status: 'OPEN' } }),
    prisma.reconBreak.count({ where: { status: 'PENDING_APPROVAL' } }),
    prisma.reconRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    prisma.atmTransaction.groupBy({ by: ['status'], _count: true, where: { createdAt: { gte: since } } }),
    prisma.payment.findFirst({ where: { status: 'UNKNOWN' }, orderBy: { createdAt: 'asc' }, select: { id: true, endToEndId: true, createdAt: true, amount: true } }),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'ACCEPTED', createdAt: { gte: since } } }),
  ]);

  const count = (s) => byStatus.find((x) => x.status === s)?._count || 0;
  const total = byStatus.reduce((a, x) => a + x._count, 0);
  const finished = count('ACCEPTED') + count('REJECTED') + count('REVERSED');
  const rails = {};
  byRail.forEach((r) => {
    rails[r.rail] = rails[r.rail] || { rail: r.rail, total: 0 };
    rails[r.rail][r.status] = r._count;
    rails[r.rail].total += r._count;
  });

  return {
    window: '24h',
    payments: {
      total,
      byStatus: Object.fromEntries(['INITIATED', 'SENT', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'REVERSED'].map((s) => [s, count(s)])),
      successRate: finished ? +(count('ACCEPTED') / finished * 100).toFixed(1) : null,
      acceptedVolume: volume._sum.amount || '0',
      latencyMs: latency[0] || { p50: 0, p95: 0 },
      byRail: Object.values(rails),
      hourly,
      oldestUnknown,
    },
    suspenseBalance: suspense?.balance || '0',
    recon: { openBreaks, pendingApproval: pendingBreaks, lastRun },
    atm: Object.fromEntries(['APPROVED', 'DECLINED', 'REVERSED', 'SUSPECT'].map((s) => [s, atmByStatus.find((x) => x.status === s)?._count || 0])),
  };
}

const recentEvents = (limit = 30) =>
  prisma.paymentEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(100, Number(limit) || 30),
    include: { payment: { select: { endToEndId: true, rail: true, amount: true, creditorName: true } } },
  });

module.exports = { summary, recentEvents };
