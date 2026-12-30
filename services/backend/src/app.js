const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { rateLimit } = require('express-rate-limit');
const env = require('./config/env');
const actor = require('./middlewares/actor');
const errorHandler = require('./middlewares/errorHandler');
const routes = require('./routes');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: env.corsOrigin, exposedHeaders: ['Idempotent-Replay'] }));
app.use(express.json({ limit: '100kb' }));
app.use(morgan('dev', { skip: (req) => req.path === '/api/stream' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', actor, routes);
app.use((req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route ${req.method} ${req.path}` } }));
app.use(errorHandler);

module.exports = app;
