# Solution design

A proof of concept for one idea: **a payment system should admit when it does not know the outcome, and make the safe next step the easy one.**

The [README](../README.md#architecture) has the diagram, and follows [one timed-out payment](../README.md#one-timed-out-payment-end-to-end).

## Decisions

| Decision | Why | Cost |
| --- | --- | --- |
| `UNKNOWN` is a status of its own | A timeout is not a failure. The scheme may have paid. | Somebody has to resolve it, so the console must make it visible. |
| Resend is always refused | It is the action most likely to pay twice. An enquiry gives the answer without that risk. | A payment that never arrived needs an enquiry first, then a new payment. |
| Idempotency key with a unique constraint | The database is the final guard, even when requests arrive together. | Clients must create a key and keep it for retries. |
| The request is stored as a hash with the key | The same key with another amount is a client bug, and it should be loud. | Any change to a field counts as a different payment. |
| One table of legal transitions | No code path can move a payment from a final status. | A new status means changing the table, the schema and the console. |
| Status, ledger and audit event in one transaction | They cannot disagree after a crash. | Longer transactions. |
| Money waits in a suspense account | The books balance even while the outcome is unknown. | One more account to watch and clear. |
| Decimal amounts, sent as strings | No floating-point rounding in balances. | Clients must format amounts. |
| Matching with a `FULL OUTER JOIN` | One query finds what is missing on either side. | It runs over a whole day at once. |
| Maker and checker must differ, checked in the API | Hiding a button is not a control. | Every correction needs two people. |
| Server-Sent Events for live updates | One direction is enough, and the browser reconnects by itself. | The event bus is in memory, so it works for one API process only. |
| Generic rails: instant, batch and RTGS | The same problems exist in every country. | No real scheme's rules or limits are modelled. |

## Assumptions

- A status enquiry always gets an answer, and the answer is final.
- "Not found at the scheme" means the payment was never received, so it is safe to reverse.
- A business date is a UTC calendar day.
- There is one currency, USD, and there are no fees.
- Limits, response codes and the sanctions word list are illustrative.

## Limits

- **No sign-in.** The user comes from an `X-User` header that anyone can set. Four-eyes shows the rule, but is not a real control until identity comes from a login.
- **The API has no access control.** The database is published on `127.0.0.1` only, but the API listens on every network interface. Do not put it on the internet as it is.
- **Approving a break records the decision only.** It does not post a ledger correction.
- **Approval has no lock.** Two checkers who approve at the same moment could both succeed, and the last one is recorded.
- **A payment can stay in `INITIATED`** if the API stops before the debit. No money has moved, but the sweeper does not look for it.
- **The audit trail is an ordinary table.** Anyone with database access can change it.
- **Matching has two sides:** the hub's payments and the scheme's report. It does not compare them with a separate core banking ledger.
- **ISO 20022 and ISO 8583 appear as names and fields.** No real messages are built, parsed or validated.
- **Test results vary in detail.** The demo data and some outcomes are random by design.

## Not built

In the order I would add them:

1. Sign-in and roles, so the maker and the checker are proven
2. Ledger postings for approved corrections
3. A lock on approval, and a sweep for payments stuck in `INITIATED`
4. An outbox and a queue between the hub and the scheme
5. Unit tests for the state machine and the ledger, and tests for the console
6. Metrics and alerts for old `UNKNOWN` payments and the suspense balance
