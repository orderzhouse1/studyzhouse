import { PracticalSubmissionStatus } from "@prisma/client";
import { isPracticalPass } from "@studyhouse/shared";

/** Technical outcomes that never consume a student's attempt. */
export const UNCOUNTED_SUBMISSION_STATUSES: PracticalSubmissionStatus[] = [
  PracticalSubmissionStatus.PROCESSING_FAILED,
  PracticalSubmissionStatus.RESUBMISSION_REQUIRED,
];

/**
 * Mock evaluations count as evidence only when a non-production environment opts in explicitly.
 * In production this is always false, whatever the variable says.
 */
export function mockEvidenceAllowed(env = process.env): boolean {
  return env.NODE_ENV !== "production" && env.QUALIFICATION_ALLOW_MOCK_EVIDENCE === "true";
}

type SubmissionEvidence = {
  status: PracticalSubmissionStatus;
  version: { passThreshold: number };
  /** Latest first. */
  evaluations: { isMock: boolean; passed: boolean; needsManualReview: boolean; totalScore: number }[];
  /** Latest first. */
  reviews: { newStatus: PracticalSubmissionStatus }[];
};

/**
 * Does this submission prove that the task was passed?
 * - Professional track: only a real, certain, automatic evaluation strictly above the threshold.
 * - Other courses: additionally an audited human review, as before.
 */
export function isPracticalPassEvidence(s: SubmissionEvidence, opts: { professional: boolean; mockAllowed?: boolean }): boolean {
  if (s.status !== PracticalSubmissionStatus.PASSED) return false;
  if (!opts.professional && s.reviews[0]?.newStatus === PracticalSubmissionStatus.PASSED) return true;
  const ev = s.evaluations[0];
  if (!ev || (ev.isMock && !(opts.mockAllowed ?? mockEvidenceAllowed()))) return false;
  return ev.passed && !ev.needsManualReview && isPracticalPass(ev.totalScore, s.version.passThreshold);
}
