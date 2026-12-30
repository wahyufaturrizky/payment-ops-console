// POC configuration. Limits here are illustrative for the demo, not real scheme limits.
module.exports = {
  HUB_BANK: { code: 'HUBBXXXX', name: 'Demo Hub Bank' },
  GL: {
    SUSPENSE: 'GL-PAYMENT-SUSPENSE', // in-flight / unknown-status funds
    SCHEME_SETTLEMENT: 'GL-SCHEME-SETTLEMENT', // net position with the scheme operator
    ATM_CASH: 'GL-ATM-CASH',
  },
  LIMITS: {
    INSTANT_PER_TXN: 50000,
    ATM_PER_TXN: 3000,
  },
  SANCTIONS_WATCHLIST: [/sanction/i, /blocked/i, /\bshell company\b/i],
  ACTORS: ['ops.maker', 'ops.checker', 'ops.lead', 'ops.demo'],
};
