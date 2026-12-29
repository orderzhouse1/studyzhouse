import { type Prisma } from "@prisma/client";

import { summarizeCoverage } from "../lib/playbackIntervals.js";
import { prisma } from "../lib/prisma.js";

/** The player allows at most 2x. The first batch reaches the server some time after playback started. */
const MAX_PLAYBACK_RATE = 2;
const FIRST_BATCH_TOLERANCE_SECONDS = 60;

/**
 * Professional track: decide on the server whether a lesson was really played, from stored playback segments.
 * Pressing "complete" and administrative completion never reach this result. Returns true when newly proven.
 *
 * Limits: segments are reported by the learner's browser. Implausible ones are rejected at ingestion, and here the
 * claimed coverage must also fit in the time that passed on the server clock.
 */
export async function verifyLessonPlayback(studentId: string, lessonId: string): Promise<{ courseId: string } | null> {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { courseId: true, durationSeconds: true, youtubeVideoId: true, course: { select: { qualificationPolicy: { select: { enabled: true, professionalTrack: true, minLessonCoveragePercent: true } } } } },
  });
  const policy = lesson?.course.qualificationPolicy;
  if (!lesson || !policy?.enabled || !policy.professionalTrack || !lesson.youtubeVideoId || !lesson.durationSeconds) return null;
  const enrollment = await prisma.enrollment.findUnique({
    where: { studentId_courseId: { studentId, courseId: lesson.courseId } },
    select: { id: true, status: true, evidenceValidFrom: true, lessonProgress: { where: { lessonId }, select: { evidenceVerifiedAt: true } } },
  });
  if (!enrollment || enrollment.status === "REVOKED") return null;
  const cutoff = enrollment.evidenceValidFrom;
  const done = enrollment.lessonProgress[0]?.evidenceVerifiedAt;
  if (done && (!cutoff || done > cutoff)) return null;

  const after: Prisma.DateTimeFilter | undefined = cutoff ? { gt: cutoff } : undefined;
  const segments = await prisma.playbackSegment.findMany({
    where: { studentId, lessonId, suspicious: false, session: { videoId: lesson.youtubeVideoId, startedAt: after } },
    select: { startSeconds: true, endSeconds: true, session: { select: { startedAt: true } } },
  });
  if (!segments.length) return null;
  const summary = summarizeCoverage(segments.map((s) => ({ start: s.startSeconds, end: s.endSeconds })), lesson.durationSeconds);
  if (summary.coveragePercent < policy.minLessonCoveragePercent) return null;
  const firstSeen = Math.min(...segments.map((s) => s.session.startedAt.getTime()));
  const elapsed = (Date.now() - firstSeen) / 1000 + FIRST_BATCH_TOLERANCE_SECONDS;
  if (summary.uniqueCoveredSeconds / MAX_PLAYBACK_RATE > elapsed) return null;

  const now = new Date();
  // Genuine evidence replaces an administrative mark, so that reverting the mark later cannot erase it.
  const proven = { isCompleted: true, evidenceVerifiedAt: now, adminCompleted: false, adminCompletedById: null };
  await prisma.lessonProgress.upsert({
    where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
    create: { enrollmentId: enrollment.id, studentId, courseId: lesson.courseId, lessonId, completedAt: now, ...proven },
    update: { completedAt: now, ...proven },
  });
  return { courseId: lesson.courseId };
}
