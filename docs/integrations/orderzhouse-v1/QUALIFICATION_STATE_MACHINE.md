# Automatic qualification: state machine

Applies to courses whose qualification policy has `professionalTrack` on. Other courses keep their existing rules. Status is always computed from stored evidence; it is never typed in by a person.

## Qualification status

The first matching row wins.

| Status | Condition |
|---|---|
| `NOT_CONFIGURED` | Policy off, or the track lacks required lessons, mandatory tasks, AI grading on a mandatory task, or an enabled auto-graded final |
| `REVOKED` | The enrollment is revoked |
| `NOT_STARTED` | No enrollment, or no activity yet |
| `QUALIFIED` | Everything in the next list is true |
| `REVISION_REQUIRED` | Every mandatory task still open was graded and needs a new attempt |
| `IN_PROGRESS` | Anything else |

`QUALIFIED` requires all of:

1. enrollment `ACTIVE` or `COMPLETED`;
2. every required, published lesson completed;
3. every mandatory task passed with a real automatic evaluation, score **strictly above** its threshold (default 80);
4. lesson quizzes passed, if the policy asks for them;
5. the final passed by automatic grading (an administrator override does not count);
6. the minimum average, if the policy sets one.

The status can move in any direction. Revoking an enrollment, reverting a lesson or changing the requirements can remove `QUALIFIED`. Each change into or out of `QUALIFIED` is recorded once, in the learning events and the audit log.

## Final assessment

```
LOCKED ──(lessons + quizzes + mandatory tasks done)──► AVAILABLE ──start──► IN_PROGRESS
                                                          ▲                    │
                                                          │        ┌───────────┼──────────────┐
                                                       (retry)  score ok   score low      score low,
                                                          │        │      attempts left   none left
                                                          │        ▼           ▼              ▼
                                                          │     PASSED      FAILED    ATTEMPTS_EXHAUSTED
                                                          └────────────────────┘
```

An administrative access exception does not unlock the final on a professional track.

## Practical task submission

| Result of the evaluation | Submission status | Uses an attempt |
|---|---|---|
| Score above the threshold | `PASSED` | yes |
| Score at or below the threshold, or off topic | `REVISION_REQUIRED` | yes |
| File unreadable or empty, or refused by the model | `RESUBMISSION_REQUIRED` | no |
| High uncertainty, invalid or contradictory output | evaluated again automatically, then `PROCESSING_FAILED` | no |
| Provider outage, quota or credential problem | stays `QUEUED`; quick retries, then hourly for about a day, then `PROCESSING_FAILED` | no |

`PROCESSING_FAILED` is recoverable: uploading the same file again evaluates it again. No outcome waits for a person. Staff may lower a result, but cannot raise one to `PASSED`.

## Mock evidence

Mock evaluations count only when `NODE_ENV` is not `production` **and** `QUALIFICATION_ALLOW_MOCK_EVIDENCE=true`. Production always ignores them. Outside production they are reported as `evidenceType: MOCK`.
