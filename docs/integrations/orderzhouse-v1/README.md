# StudyzHouse ↔ OrderzHouse integration contract, V1

Status: **proposed**. Implemented on the StudyzHouse side and switched off by default. Both sides must agree before it is activated.

- StudyzHouse is authoritative for training and qualification.
- OrderzHouse is authoritative for employment eligibility and memberships. `QUALIFIED` is an input to that decision, not the decision.

The JSON files in [`fixtures/`](fixtures/) are part of the contract. StudyzHouse validates them in its test suite against the schemas in `packages/shared/src/schemas/orderzhouseIntegration.ts`.

## 1. Endpoints

| Direction | Method and path | Purpose |
|---|---|---|
| OrderzHouse → StudyzHouse | `POST /integrations/orderzhouse/v1/activation-grants` | Create a short-lived, single-use course activation grant |
| OrderzHouse → StudyzHouse | `GET /integrations/orderzhouse/v1/qualifications/:linkId/:courseId` | Read the current qualification snapshot |
| StudyzHouse → OrderzHouse | `POST /integrations/studyzhouse/v1/qualification-events` | Receive a snapshot whenever it changes |

The StudyzHouse API is served under `/api/v1`, so the full URL is `https://<studyzhouse-host>/api/v1/integrations/orderzhouse/v1/...`. **The `/api/v1` prefix is not part of the signed path.** StudyzHouse calls `ORDERZHOUSE_BASE_URL` + the contract path. If OrderzHouse adds a prefix, it goes in that base URL and is not signed either.

StudyzHouse answers 404 to every integration request while the integration is off or incompletely configured.

## 2. Identifiers

| Field | Created by | Meaning |
|---|---|---|
| `linkId` | OrderzHouse | One attempt to link one OrderzHouse account. Never reused after the link ends |
| `orderzSubjectId` | OrderzHouse | Stable opaque id of the OrderzHouse account |
| `studentId`, `courseId`, `enrollmentId` | StudyzHouse | Stable opaque ids |

Identifiers sent by OrderzHouse match `^[A-Za-z0-9_-]{8,128}$`. Never use an email address, phone number, name or national id. Accounts are never matched by email.

## 3. Request authentication (both directions)

HTTPS only. Each direction has its own key id and secret (32+ random characters); the two secrets must differ. Secrets are exchanged out of band.

| Header | Value |
|---|---|
| `X-Integration-Key` | Key id |
| `X-Integration-Timestamp` | Unix time in seconds (10 digits) |
| `X-Integration-Nonce` | Random, 16–64 characters of `A-Za-z0-9_-`, never reused |
| `X-Integration-Signature` | `v1=` + lowercase hex HMAC-SHA256 |

String to sign, lines joined with `\n` and no trailing newline:

```
v1
<METHOD>
<contract path>
<timestamp>
<nonce>
<lowercase hex SHA-256 of the raw body; SHA-256 of the empty string for GET>
```

The receiver must:

1. compute the hash over the raw bytes received, not over re-serialized JSON;
2. compare signatures in constant time;
3. reject timestamps more than 300 seconds from its own clock;
4. reject a nonce it has already seen, and remember nonces for longer than that window.

A retry is a new request: new timestamp, new nonce, new signature. Query strings are not used and are rejected. During rotation StudyzHouse accepts the current and the previous inbound key.

`fixtures/signature-vectors.json` holds test-only vectors for each direction. Implement against these first.

## 4. Create an activation grant

`POST /integrations/orderzhouse/v1/activation-grants`, with header `Idempotency-Key` (16–128 characters of `A-Za-z0-9_-`).

| Field | Required | Notes |
|---|---|---|
| `linkId` | yes | |
| `orderzSubjectId` | yes | |
| `courseId` | yes | Must be the approved qualification track |
| `subjectLabel` | no | **Proposed addition.** Masked account label shown to the student before they confirm, e.g. `s*** m***` |

The response is `201` when created and `200` for a repeated `Idempotency-Key` with the same body. See `activation-grant.*.json`.

- `activationUrl` is present only while `grantStatus` is `ISSUED`. Show it only to the signed-in account owner. Do not log it.
- The token is in the URL fragment, so it is not sent to servers or written to access logs.
- A grant expires after 30 minutes by default. A new grant for the same link and course cancels the earlier unused one.
- `linkStatus`: `PENDING`, `ACTIVE`, `ENDED`. `grantStatus`: `ISSUED`, `CONSUMED`, `EXPIRED`.

What happens next on StudyzHouse:

1. The person opens the URL and signs in or creates an account.
2. They see the OrderzHouse label, their StudyzHouse account and the course, tick a consent box and confirm.
3. StudyzHouse links the accounts and redeems the grant through its normal activation code service. If the student is already enrolled, nothing is redeemed and their progress is kept.
4. The first event (revision 1) is sent.

One OrderzHouse subject has at most one active link, and so does one StudyzHouse student. A grant never restores an enrollment that StudyzHouse revoked.

## 5. Qualification snapshot

The body of an event is the snapshot itself. `GET` returns the same object as `{ "success": true, "data": <snapshot> }`.

| Field | Meaning |
|---|---|
| `eventId` | UUID, unique for each revision |
| `schemaVersion` | `1` |
| `revision` | Starts at 1 and increases by 1 for each `linkId` + `courseId`. A new revision exists only when a value changed |
| `linkId`, `orderzSubjectId`, `studentId`, `courseId` | See section 2 |
| `enrollmentId` | Null if there is no enrollment |
| `enrollmentStatus` | `NONE`, `ACTIVE`, `COMPLETED`, `REVOKED`. `ACTIVE` and `COMPLETED` are both valid: passing the final moves an enrollment to `COMPLETED` |
| `policyVersion` | Version of the track requirements used |
| `requiredLessons`, `completedRequiredLessons` | Counts |
| `requiredTasks`, `passedRequiredTasks` | Counts of mandatory practical tasks |
| `finalAssessmentStatus` | `NOT_CONFIGURED`, `LOCKED`, `AVAILABLE`, `IN_PROGRESS`, `FAILED` (attempts remain), `ATTEMPTS_EXHAUSTED`, `PASSED` |
| `qualificationStatus` | `NOT_CONFIGURED`, `NOT_STARTED`, `IN_PROGRESS`, `REVISION_REQUIRED`, `QUALIFIED`, `REVOKED`. `REVOKED` covers a revoked enrollment, a suspended or deleted StudyzHouse account, and an ended link. After a link ends, nothing newer is shared |
| `evidenceType` | `REAL_AUTOMATIC`, `MOCK` (at least one mandatory task rests on a mock evaluation), `NONE` (no mandatory task passed yet) |
| `qualifiedAt` | Time of the current qualification. Null unless `QUALIFIED` |
| `updatedAt` | Time this revision was created |

### Acceptance rule for OrderzHouse

Treat a person as professionally qualified only when, in the highest revision received:

`qualificationStatus = QUALIFIED` **and** `evidenceType = REAL_AUTOMATIC` **and** `enrollmentStatus` is `ACTIVE` or `COMPLETED`.

Any other combination is not qualified, including `QUALIFIED` with `MOCK` (`event.06-mock-must-be-rejected.json`). Qualification can be lost: a later `REVOKED`, `IN_PROGRESS`, `REVISION_REQUIRED` or `NOT_CONFIGURED` replaces an earlier `QUALIFIED`.

### Never sent

Names, emails, phone numbers, identity documents, credentials, scores, submissions, answers, AI feedback, payments or prices.

## 6. Event delivery

- Delivery is at least once and may arrive out of order.
- OrderzHouse verifies the signature, stores the event, then answers any `2xx`. Anything else, a redirect, or no answer within 10 seconds is retried.
- Deduplicate by `eventId`. Ignore a revision that is not higher than the stored one for the same `linkId` + `courseId`. Answer `2xx` in both cases.
- Retries start after 30 seconds and double up to one hour, for 20 attempts. After that the delivery is marked dead, and an hourly job revives it if it is still the latest revision.
- The hourly job also recomputes every active link, so a change made outside the normal flow is found within an hour.

OrderzHouse should call `GET` before a decision that matters, such as granting a membership, and periodically for active links. `GET` recomputes first, so it is correct even when an event was lost.

## 7. Errors

`{ "success": false, "error": { "code": "...", "message": "..." } }`. Use `code`, not `message`.

| HTTP | Code | Action |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `IDEMPOTENCY_KEY_REQUIRED` | Fix the request |
| 401 | `INVALID_SIGNATURE`, `STALE_REQUEST`, `REPLAYED_REQUEST` | Check key, clock and nonce |
| 403 | `HTTPS_REQUIRED` | Use HTTPS |
| 404 | `NOT_FOUND` | Integration is off |
| 404 | `COURSE_NOT_APPROVED` | Not a qualification track |
| 404 | `LINK_NOT_FOUND`, `QUALIFICATION_NOT_FOUND` | Unknown link, or the course was not activated through this link |
| 409 | `LINK_NOT_CONFIRMED` | The student has not confirmed yet |
| 409 | `LINK_ENDED`, `LINK_SUBJECT_MISMATCH`, `SUBJECT_ALREADY_LINKED` | Resolve the link |
| 409 | `COURSE_NOT_READY` | The track is not published or not completely configured |
| 409 | `IDEMPOTENCY_CONFLICT` | Key reused with another body |
| 409 | `CONFLICT` | Retry with the same key |
| 429 | `RATE_LIMITED` | Back off |
| 503 | `INTEGRATION_MISCONFIGURED` | Contact StudyzHouse |

## 8. Open points for the joint review

1. **Forwarded links.** Someone could send their own activation link to another StudyzHouse student and persuade them to confirm it, which would attach that student's qualification to the wrong OrderzHouse account. The confirmation page shows both accounts and warns about this, but the warning only works if OrderzHouse sends `subjectLabel`. Proposal: OrderzHouse shows the pending link in the person's own account and asks for a second confirmation there before using it.
2. Accept or reject `subjectLabel`.
3. The final `courseId`. It exists only after the track is approved and created.
4. Who ends a link, and how OrderzHouse asks for it. Today only a StudyzHouse super admin can end one. A `REVOKED` snapshot is then sent.

## 9. StudyzHouse configuration

Names only; values live in the server environment: `ORDERZHOUSE_INTEGRATION_ENABLED`, `ORDERZHOUSE_BASE_URL`, `ORDERZHOUSE_INBOUND_KEY_ID`, `ORDERZHOUSE_INBOUND_SECRET`, `ORDERZHOUSE_INBOUND_PREVIOUS_KEY_ID`, `ORDERZHOUSE_INBOUND_PREVIOUS_SECRET`, `ORDERZHOUSE_OUTBOUND_KEY_ID`, `ORDERZHOUSE_OUTBOUND_SECRET`, `ORDERZHOUSE_GRANT_ISSUER_USER_ID`, `ORDERZHOUSE_GRANT_TTL_MINUTES`.

Activation grants are derived from `ACTIVATION_CODE_PEPPER`. Changing it invalidates every unused activation code, including grants.
