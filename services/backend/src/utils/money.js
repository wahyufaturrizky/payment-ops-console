const { Prisma } = require('@prisma/client');

/** Parse a money amount without ever touching binary floating point maths. */
function parseAmount(v) {
  const s = String(v ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const d = new Prisma.Decimal(s);
  return d.gt(0) ? d.toDecimalPlaces(2) : null;
}

const fmt = (d) => new Prisma.Decimal(d).toFixed(2);

module.exports = { parseAmount, fmt, Decimal: Prisma.Decimal };
