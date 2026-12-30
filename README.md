<p><img src="apps/web/public/favicon.svg" alt="" height="44"></p>

# Payment Ops Console

**When a payment times out, find out what happened before anyone pays twice.**

[![Checks](https://github.com/wahyufaturrizky/payment-ops-console/actions/workflows/checks.yml/badge.svg)](https://github.com/wahyufaturrizky/payment-ops-console/actions/workflows/checks.yml)

A small payment hub and the console its operations team would use. It covers the hard parts of moving money: safe retries, payments with an unknown outcome, reconciliation with four-eyes approval, and ATM withdrawals that debit the customer but give no cash.

> **Proof of concept, synthetic data only.** Every bank, person, account and payment is invented by [a script in this repository](services/backend/prisma/seed.js). The payment scheme, the settlement report and the ATM network are simulators. Nothing here connects to a real bank, and it is not ready for production.

| ![Dashboard with unknown payments, success rate and payments per hour](docs/images/dashboard.jpg) | ![One payment with its path through the state machine](docs/images/payment.jpg) |
| --- | --- |
| **Dashboard:** what needs a person right now | **Payment:** the path it took, and why |
| ![Reconciliation run with matched records and breaks](docs/images/reconciliation.jpg) | ![ATM switch simulator showing a debited customer who got no cash](docs/images/atm.jpg) |
| **Reconciliation:** one person proposes, another approves | **ATM switch:** debited, but no cash came out |

Node.js 22 · Express · Prisma · PostgreSQL 16 · React 19 · React Router 8 · TanStack Query · Tailwind 4 · Docker

## One timed-out payment, end to end

```mermaid
sequenceDiagram
  autonumber
  actor O as Operator
  participant W as Console
  participant H as Payment hub
  participant S as Scheme (simulated)

  O->>W: Send a payment
  W->>H: POST /api/payments + Idempotency-Key
  H->>H: Debit the payer into suspense, status SENT
  H->>S: pacs.008
  Note over S: May have paid, but the answer is lost
  H->>H: No answer in time, status UNKNOWN
  O->>W: Resend
  W->>H: POST /api/payments/{id}/resend
  H-->>W: 409, it could pay twice
  O->>W: Status enquiry
  W->>H: POST /api/payments/{id}/status-enquiry
  H->>S: pacs.028
  alt The scheme paid
    S-->>H: ACSC
    H->>H: Suspense to settlement, ACCEPTED
  else Rejected or never received
    S-->>H: RJCT
    H->>H: Suspense back to the payer, REVERSED
  end
```

## Architecture

```mermaid
flowchart LR
  UI["React console"] -->|REST| API
  API -->|"live events (SSE)"| UI
  subgraph API["Express API"]
    pay["payments<br/>idempotency, state machine"]
    rec["reconciliation<br/>maker-checker"]
    atm["ATM switch<br/>ISO 8583 simulator"]
    sweep["sweeper<br/>finds stuck payments"]
    led["ledger<br/>double entry"]
  end
  sch["Scheme simulator"]
  pay <--> sch
  pay --> led
  atm --> led
  led --> db[("PostgreSQL")]
  pay & rec & atm & sweep & sch --> db
```

The reasons behind this shape, and what each choice costs, are in [docs/solution.md](docs/solution.md).

## What happens when things go wrong

| Situation | Result | Where |
| --- | --- | --- |
| The same request arrives twice, or five times at once | One payment, one debit. The others get the original back | [`payments.js`](services/backend/src/services/payments.js) |
| An idempotency key is reused for another payment | Refused with `422` | [`payments.js`](services/backend/src/services/payments.js) |
| The scheme does not answer | Status `UNKNOWN`, the money stays in suspense, and resending is refused with `409` | [`payments.js`](services/backend/src/services/payments.js) |
| The API stops while it waits for the scheme | The sweeper marks the payment `UNKNOWN` | [`sweeper.js`](services/backend/src/services/sweeper.js) |
| Two processes update one payment | The second gets a conflict, and its ledger entries roll back | [`stateMachine.js`](services/backend/src/services/stateMachine.js) |
| The scheme rejects after the debit | The payer is credited back automatically | [`payments.js`](services/backend/src/services/payments.js) |
| Somebody approves their own correction | Refused with `403` | [`recon.js`](services/backend/src/services/recon.js) |
| An ATM debits the customer but gives no cash | Marked `SUSPECT`. An operator checks the journal and refunds | [`atm.js`](services/backend/src/services/atm.js) |

## Run it locally

You need Docker, Node.js 22 or later, and pnpm 10. Ports 4000, 5173 and 5434 must be free.

Start the database and the API:

```bash
cd services/backend
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:deploy
pnpm db:seed
pnpm dev
```

In a second terminal, start the console:

```bash
cd apps/web
pnpm install
pnpm dev
```

Open http://localhost:5173. The API answers on http://localhost:4000/api/health.

`pnpm db:seed` replaces all data with a new random set. `pnpm db:down` stops the database and keeps its data.

## Try this

[`docs/walkthrough.md`](docs/walkthrough.md) gives the expected result of each step.

1. Send a payment, then send it five more times at once.
2. Make the scheme time out, and try to resend.
3. Reconcile the day, and try to approve your own correction.
4. Withdraw cash that never comes out, and refund the customer.

## Tests

With the API running:

```bash
cd services/backend
pnpm smoke
```

It makes 27 end-to-end checks against the running API and a real PostgreSQL, and adds its own payments to the demo data. On every push, CI runs them on a fresh database, then type-checks and builds the console. There are no unit tests, and no automated tests for the console.

## Where things are

| Path | Contents |
| --- | --- |
| [`services/backend/src/services`](services/backend/src/services) | Payments, state machine, ledger, reconciliation, ATM switch, scheme simulator |
| [`services/backend/src/routes`](services/backend/src/routes/index.js) | Every API route |
| [`services/backend/prisma`](services/backend/prisma) | Database schema, migration and demo data |
| [`services/backend/scripts/smoke.js`](services/backend/scripts/smoke.js) | End-to-end checks |
| [`apps/web/src/pages`](apps/web/src/pages) | One file for each screen |
| [`docs/solution.md`](docs/solution.md) | Decisions with their costs, assumptions, limits, and what is not built |
| [`docs/walkthrough.md`](docs/walkthrough.md) | The "Try this" steps with expected results |

## Author

**Wahyu Fatur Rizky** · [LinkedIn](https://linkedin.com/in/wahyu-fatur-rizky/) · [GitHub](https://github.com/wahyufaturrizky)
