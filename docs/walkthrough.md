# Walkthrough

The "Try this" steps with the result to expect. First start the app as described in the [README](../README.md#run-it-locally), then open http://localhost:5173.

The demo data is random, so your totals will differ from the screenshots.

## 1. A retry cannot pay twice

| Do this | Expect |
| --- | --- |
| Open **New payment** and choose **Look up**. | A masked name at Demo Bank A, to confirm before sending. |
| Under the scheme simulator choose **Accept**, then **Send payment**. | `201`, and the payment is `ACCEPTED`. |
| Choose **Retry same key**. | `200` and a **replay** label. It is the same payment. |
| Choose **5× concurrent**. | "5 concurrent requests → 1 payment". |
| Choose **Same key, different amount**. | `422`: the key was already used for a different payment. |

![New payment with the result of each attempt](images/idempotency.jpg)

## 2. The scheme does not answer

| Do this | Expect |
| --- | --- |
| Open **New payment** again, choose **Timeout**, then **Send payment**. | After about 2.5 seconds, the payment is `UNKNOWN`. |
| Open it from **Attempts** and choose **Resend payment**. | Blocked: the scheme may already have paid. |
| Choose **Status enquiry (pacs.028)**. | `ACCEPTED` if the scheme had paid, or `REVERSED` with the payer credited back. It is random, as the simulator decides. |
| Read the state machine, the audit trail and the ledger postings. | The path through `UNKNOWN` is highlighted, and debits equal credits. |

## 3. Reconcile, with four eyes

| Do this | Expect |
| --- | --- |
| Open **Reconciliation** and choose **Run matching**, with **Inject realistic breaks** on. | Matched records, and a list of breaks: a wrong amount, a missing record, a duplicate and an unknown one. Payments still `UNKNOWN` may add status breaks. |
| Choose **Propose** on a break. | It waits for approval. |
| Choose **Approve as ops.maker**. | Refused: maker and checker must be different people. |
| Under **Acting as**, switch to `ops.checker` and approve. | The break is `RESOLVED`, with both names. |

## 4. Debited, but no cash

| Do this | Expect |
| --- | --- |
| Open **ATM switch**, choose **Debited, no cash**, then **Insert card & withdraw**. | `SUSPECT`: approved with code `00`, but the electronic journal says NOT DISPENSED. |
| Choose a message in the diagram. | Its ISO 8583 data elements. The card number is masked. |
| Choose **Raise manual 0420 & refund customer**. | The customer is credited back. |

## Break it on purpose

| Do this | Expect |
| --- | --- |
| Pay the mobile number `15550100199`. | `REJECTED` with `RR04`, a sanctions hit. |
| Pay 5000.00 from account `1001000005`. | `REJECTED` with `AM04`, insufficient funds. Nothing is posted to the ledger. |
| Withdraw with the card `4111111111111112`. | `DECLINED` with code `14`, because the check digit is wrong. |

## Start again

This replaces all payments with a new random set. In `services/backend`:

```bash
pnpm db:seed
```
