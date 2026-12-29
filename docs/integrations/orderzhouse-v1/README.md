# OrderzHouse integration V1

`contract/` is the frozen shared contract (V1, revision U1), byte for byte as received. Do not edit it. A change needs a new revision agreed by both teams; a test compares every file with `SHA256SUMS.txt`.

## Where things are

| Part | File |
|---|---|
| Wire schemas | `packages/shared/src/schemas/orderzhouseIntegration.ts` |
| Signature, nonce, error format | `apps/api/src/middlewares/requireIntegrationSignature.ts`, `lib/integrationSignature.ts` |
| Configuration rules | `apps/api/src/lib/orderzhouseConfig.ts` |
| Grants, linking, snapshots, delivery | `apps/api/src/services/orderzhouseIntegration.service.ts` |
| Qualification rules and approved versions | `apps/api/src/services/qualification.service.ts` |
| Lesson evidence from playback | `apps/api/src/services/lessonEvidence.service.ts` |

## How linking works

1. OrderzHouse requests a grant and receives a link with a single-use token in the URL fragment.
2. The signed-in student agrees. This creates a candidate and shows a 10-character code. There is no link and no enrollment yet.
3. OrderzHouse sends the code back in a signed request. Only then are the link, the enrollment and the first snapshot created, in one transaction.

## Rules worth knowing before changing code

- Take the link lock (`lockLink`) before any other lock.
- An approved policy version freezes the requirements. Learners stay on the version they were granted. Lesson videos and task files are served live, so make material content changes in a copy of the course.
- `Enrollment.evidenceValidFrom` starts a new evidence cycle. The database trigger `enrollment_evidence_reset` sets it when a revoked enrollment is restored. `prisma db push` does not create this trigger, and grants are refused without it: run the migration SQL.
- A `REVOKED` snapshot stays the current one until OrderzHouse acknowledges it. Nothing positive follows the end of a link.
- Lessons count only through web playback telemetry. The mobile app does not send it yet.

## Turning it on

Off by default. Set the `ORDERZHOUSE_*` values from `.env.example`. If any value is missing or unsafe, the endpoints answer 404 and the API log names the variable, never its value. Then approve a policy version for the course in the super admin practical assignments page.

## Tests

`TEST_DATABASE_URL=... pnpm --filter @studyhouse/api exec vitest run orderzhouse professional`

They use a local stand-in for OrderzHouse. They do not replace the joint tests in `contract/JOINT_ACCEPTANCE.md`.
