# Joint Phase 02 acceptance matrix

Run against BOTH real application implementations in isolated shared staging (not production). Fixtures are synthetic, including the positive REAL_AUTOMATIC wire message. They do not attest to actual paid AI grading.

| ID | Scenario | Expected |
|---|---|---|
| C01 | Independent Node verifier runs all signature vectors; raw HTTP path and UTF-8 bytes | Identical hashes and signatures |
| C02 | Strip API prefix, alter raw body, wrong key, expired timestamp, reuse nonce | Rejected; no DB mutation |
| C03 | Duplicate grant same body/new nonce; same ID different body | Same grant lifecycle; conflict on different body |
| C04 | SH browser login and consent only | Candidate, no new enrollment or usable OH qualification |
| C05 | Wrong OH session, wrong candidate or expired/incorrect code, replay/forward token | No link or enrollment; bounded attempts |
| C06 | Correct second confirmation, retry after lost response | Exactly one active link/enrollment, same confirmation operation |
| C07 | Existing valid enrollment; concurrent links from two accounts | Reuse valid enrollment; uniqueness holds |
| C08 | Outbox retry, duplicate event, stale revision, changed same revision/ID, wrong IDs | One canonical result; conflicts blocked |
| C09 | Qualified wire fixture with incomplete requirements/mock/human result | Reject; no eligibility |
| C10 | Unlink/revoke, lost terminal event, delayed positive event | Tombstone persists; terminal reconciliation; no reactivation |
| C11 | Revocation then fresh requalification | Revocation acknowledged first; no old automatic restoration |
| C12 | New policy version | Old attestation retains original policy; no silent rewrite |
| C13 | Provider failure, job restart, prior manual attempt, manually completed lesson | No fabricated pass or academic penalty for technical error |
| C14 | Task 80 vs 81, final 79 vs 80, cooldown, no final before all prerequisites | Strict task >80; final >=80 per draft policy; automated retry |
| C15 | Temporary SH outage; missing/stale result; lost events and recovery | No new eligibility inferred; existing accepted rights and active work protected |
| C16 | Protected OH cohort / paid pending-start / expired / identity recapture / restrictions | Training-only exemption; all other gates intact |
| C17 | Apply/bid vs actually receive first real order; admin/WhatsApp/article applicable paths | Term never starts early; starts once on qualifying event |
| C18 | Legacy mobile client and Web AR/EN plus existing locales | No forced rollout or broken delivery; actionable navigation |
| C19 | Migration and rollback in isolated DBs; flags off | No changes to existing rights; 224 history respected |
| C20 | Real AI provider grading | Blocked until approved limited paid trial; no claim of live qualification from fixture |

Report each case PASS / FAIL / BLOCKED / NOT RUN with evidence, actual peer HTTP traces (redacted), both commit SHAs and contract SHA. No production release from Phase 02.
