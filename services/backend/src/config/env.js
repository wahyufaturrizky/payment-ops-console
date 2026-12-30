require('dotenv').config();

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

module.exports = {
  port: num(process.env.PORT, 4000),
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  scheme: {
    latencyMs: num(process.env.SCHEME_LATENCY_MS, 600),
    timeoutMs: num(process.env.SCHEME_TIMEOUT_MS, 2500),
  },
  stuckSweepSeconds: num(process.env.STUCK_SWEEP_SECONDS, 30),
};
