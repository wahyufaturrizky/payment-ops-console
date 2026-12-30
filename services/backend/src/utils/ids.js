const crypto = require('crypto');
const { HUB_BANK } = require('../config/constants');

const digits = (n) => Array.from({ length: n }, () => crypto.randomInt(10)).join('');

/** ISO 20022 style end-to-end id: YYYYMMDD + BIC + 'H' + sequence */
function endToEndId(date = new Date()) {
  const d = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `${d}${HUB_BANK.code}H${digits(10)}`;
}

const stan = () => digits(6);
const rrn = () => digits(12);
const authCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

/** Stable hash of the request body: same key + different payload must be rejected */
function requestHash(obj) {
  const sorted = JSON.stringify(obj, Object.keys(obj).sort());
  return crypto.createHash('sha256').update(sorted).digest('hex');
}

module.exports = { endToEndId, stan, rrn, authCode, requestHash, digits };
