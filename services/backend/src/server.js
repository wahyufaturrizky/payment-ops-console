const app = require('./app');
const env = require('./config/env');
const prisma = require('./lib/prisma');
const sweeper = require('./services/sweeper');

const server = app.listen(env.port, () => {
  console.log(`Payment Hub API on http://localhost:${env.port}/api  (health: /api/health)`);
  sweeper.start();
});

const shutdown = async (sig) => {
  console.log(`${sig}: shutting down`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};
['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => shutdown(s)));
