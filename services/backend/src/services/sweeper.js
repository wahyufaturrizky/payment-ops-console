const prisma = require('../lib/prisma');
const env = require('../config/env');
const bus = require('../lib/bus');

/**
 * Stuck-payment sweeper: real-time payments still SENT after the threshold are flagged
 * UNKNOWN for investigation. FOR UPDATE SKIP LOCKED means it never blocks or fights the
 * online flow that may be finishing the same rows.
 */
async function sweep(thresholdSeconds = env.stuckSweepSeconds) {
  const flagged = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`
      UPDATE "Payment" SET status = 'UNKNOWN'::"PaymentStatus", "updatedAt" = now()
      WHERE id IN (
        SELECT id FROM "Payment"
        WHERE status = 'SENT' AND rail <> 'BATCH'
          AND "sentAt" < now() - make_interval(secs => ${thresholdSeconds})
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id`;
    if (rows.length) {
      await tx.paymentEvent.createMany({
        data: rows.map((r) => ({ paymentId: r.id, fromStatus: 'SENT', toStatus: 'UNKNOWN', message: 'sweeper', detail: `Still SENT after ${thresholdSeconds}s: flagged UNKNOWN for status enquiry`, actor: 'stuck-sweeper' })),
      });
    }
    return rows;
  });
  if (flagged.length) bus.emit('payment', { swept: flagged.length });
  return flagged.length;
}

function start() {
  const ms = Math.max(5, env.stuckSweepSeconds) * 1000;
  const h = setInterval(() => sweep().catch((e) => console.error('[sweeper]', e.message)), ms);
  h.unref();
  return h;
}

module.exports = { sweep, start };
