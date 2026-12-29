import { CourseStatus, LearningEventSource, LessonStatus, Prisma } from "@prisma/client";
import type { TelemetryBatch } from "@studyhouse/shared";

import { AppError } from "../lib/AppError.js";
import { isPlausibleSegment, summarizeCoverage } from "../lib/playbackIntervals.js";
import { prisma } from "../lib/prisma.js";
import { assertStudentEnrollmentForPublishedCourse } from "./studentLearning.service.js";
import { studentCanAccessCourse } from "../lib/qaPrivateCourses.js";
import { verifyLessonPlayback } from "./lessonEvidence.service.js";
import { syncAutomaticQualificationSafe } from "./qualification.service.js";

/** Max allowed difference between player-reported and stored lesson duration. */
const DURATION_TOLERANCE_SECONDS = 15;
/** Client timestamps further than this from server time are treated as untrusted. */
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

export type IngestResult = {
  acceptedEvents: number;
  acceptedSegments: number;
  suspiciousSegments: number;
  duplicateEvents: number;
};

function classifyUserAgent(ua: string | undefined): string | null {
  if (!ua) return null;
  if (/mobile|android|iphone|ipad/i.test(ua)) return "mobile-web";
  return "desktop-web";
}

/**
 * Ingest a batch of browser-observed playback telemetry.
 * Identity comes only from the authenticated session (studentId argument).
 */
export async function ingestTelemetryBatch(
  studentId: string,
  batch: TelemetryBatch,
  userAgent?: string,
): Promise<IngestResult> {
  const lesson = await prisma.lesson.findFirst({
    where: { id: batch.lessonId, status: LessonStatus.PUBLISHED },
    select: { id: true, courseId: true, youtubeVideoId: true, durationSeconds: true, course: { select: { id: true, status: true } } },
  });
  if (!lesson || !studentCanAccessCourse(lesson.course)) {
    throw new AppError("NOT_FOUND", "الدرس غير متاح.", 404);
  }
  const { enrollment } = await assertStudentEnrollmentForPublishedCourse(studentId, lesson.courseId);

  if (!lesson.youtubeVideoId || lesson.youtubeVideoId !== batch.videoId) {
    throw new AppError("TELEMETRY_VIDEO_MISMATCH", "معرّف الفيديو لا يطابق الدرس.", 400);
  }

  // Trusted duration: stored lesson duration wins; player duration only fills a gap.
  let duration = lesson.durationSeconds ?? 0;
  if (duration <= 0) {
    if (!batch.playerDuration || batch.playerDuration <= 0) {
      // Cannot validate positions without any duration; keep events, skip segments.
      duration = 0;
    } else {
      duration = Math.round(batch.playerDuration);
    }
  } else if (
    batch.playerDuration &&
    Math.abs(batch.playerDuration - duration) > DURATION_TOLERANCE_SECONDS
  ) {
    // Video asset changed or duration stale; record but trust the stored value.
  }

  let session = await prisma.playbackSession.findUnique({
    where: { studentId_clientSessionId: { studentId, clientSessionId: batch.sessionId } },
  });
  if (session && session.lessonId !== lesson.id) {
    throw new AppError("TELEMETRY_SESSION_MISMATCH", "جلسة التشغيل تخص درسًا آخر.", 400);
  }
  if (!session) {
    session = await prisma.playbackSession
      .create({
        data: {
          studentId,
          courseId: lesson.courseId,
          lessonId: lesson.id,
          enrollmentId: enrollment.id,
          clientSessionId: batch.sessionId,
          videoId: batch.videoId,
          durationSeconds: duration,
          userAgentClass: classifyUserAgent(userAgent),
        },
      })
      .catch(async (e: unknown) => {
        // Concurrent first batches from the same tab: re-read.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
          return prisma.playbackSession.findUniqueOrThrow({
            where: { studentId_clientSessionId: { studentId, clientSessionId: batch.sessionId } },
          });
        }
        throw e;
      });
  }

  const now = Date.now();
  const maxPos = duration > 0 ? duration + DURATION_TOLERANCE_SECONDS : 86_400;

  const eventRows: Prisma.LearningEventCreateManyInput[] = batch.events.map((e) => {
    const positionOk = e.position === undefined || e.position <= maxPos;
    const skewOk = Math.abs(e.clientTs - now) <= MAX_CLOCK_SKEW_MS;
    return {
      studentId,
      courseId: lesson.courseId,
      lessonId: lesson.id,
      sessionId: session!.id,
      type: e.type,
      source: LearningEventSource.BROWSER,
      clientEventId: `${batch.sessionId}:${e.eventId}`,
      seq: e.seq,
      positionSeconds: positionOk ? e.position ?? null : null,
      prevPosition: e.prevPosition !== undefined && e.prevPosition <= maxPos ? e.prevPosition : null,
      playbackRate: e.rate ?? null,
      visibility: e.visibility ?? null,
      clientTs: skewOk ? new Date(e.clientTs) : null,
      metadata: positionOk && skewOk ? undefined : { untrusted: { position: !positionOk, clock: !skewOk } },
    };
  });

  let suspicious = 0;
  const segmentRows: Prisma.PlaybackSegmentCreateManyInput[] = [];
  if (duration > 0) {
    for (const s of batch.segments) {
      const plausible = isPlausibleSegment({
        start: s.start,
        end: s.end,
        rate: s.rate,
        wallClockSeconds: s.wallClockSeconds,
        duration,
      });
      if (!plausible) suspicious++;
      segmentRows.push({
        sessionId: session.id,
        studentId,
        lessonId: lesson.id,
        clientSegmentId: s.segmentId,
        startSeconds: Math.max(0, Math.min(s.start, duration)),
        endSeconds: Math.max(0, Math.min(s.end, duration)),
        playbackRate: s.rate,
        wallClockSeconds: s.wallClockSeconds,
        hidden: s.hidden,
        suspicious: !plausible,
        suspiciousReason: plausible ? null : "IMPLAUSIBLE_CONTENT_ADVANCE",
      });
    }
  }

  const [ev, seg] = await prisma.$transaction([
    prisma.learningEvent.createMany({ data: eventRows, skipDuplicates: true }),
    prisma.playbackSegment.createMany({ data: segmentRows, skipDuplicates: true }),
    prisma.playbackSession.update({
      where: { id: session.id },
      data: {
        lastEventAt: new Date(),
        lastSeq: Math.max(session.lastSeq, ...batch.events.map((e) => e.seq), -1),
        lastPosition: batch.events.length
          ? batch.events.reduce((a, b) => (b.seq > a.seq ? b : a)).position ?? session.lastPosition
          : session.lastPosition,
        endedObserved: session.endedObserved || batch.events.some((e) => e.type === "VIDEO_ENDED"),
        ...(session.durationSeconds === 0 && duration > 0 ? { durationSeconds: duration } : {}),
      },
    }),
    prisma.lessonPlaybackSummary.upsert({
      where: { studentId_lessonId: { studentId, lessonId: lesson.id } },
      create: { studentId, lessonId: lesson.id, courseId: lesson.courseId, durationSeconds: duration, dirty: true },
      update: { dirty: true },
    }),
  ]);

  return {
    acceptedEvents: ev.count,
    acceptedSegments: seg.count,
    suspiciousSegments: suspicious,
    duplicateEvents: eventRows.length - ev.count,
  };
}

/** Recompute one student+lesson summary from stored segments and events. */
export async function recomputeLessonSummary(studentId: string, lessonId: string): Promise<void> {
  const [lesson, segments, sessions, seekEvents] = await Promise.all([
    prisma.lesson.findUnique({ where: { id: lessonId }, select: { courseId: true, durationSeconds: true } }),
    prisma.playbackSegment.findMany({
      where: { studentId, lessonId },
      select: { startSeconds: true, endSeconds: true, wallClockSeconds: true, playbackRate: true, hidden: true, suspicious: true, createdAt: true },
    }),
    prisma.playbackSession.findMany({
      where: { studentId, lessonId },
      select: { startedAt: true, lastEventAt: true, durationSeconds: true },
    }),
    prisma.learningEvent.findMany({
      where: { studentId, lessonId, type: "VIDEO_SEEK" },
      select: { positionSeconds: true, prevPosition: true },
    }),
  ]);
  if (!lesson) return;
  const duration =
    lesson.durationSeconds && lesson.durationSeconds > 0
      ? lesson.durationSeconds
      : Math.max(0, ...sessions.map((s) => s.durationSeconds));

  const trusted = segments.filter((s) => !s.suspicious);
  const summary = summarizeCoverage(
    trusted.map((s) => ({ start: s.startSeconds, end: s.endSeconds })),
    duration,
  );
  let fwd = 0;
  let back = 0;
  for (const e of seekEvents) {
    if (e.positionSeconds == null || e.prevPosition == null) continue;
    if (e.positionSeconds > e.prevPosition + 1) fwd++;
    else if (e.positionSeconds < e.prevPosition - 1) back++;
  }
  const times = sessions.flatMap((s) => [s.startedAt.getTime(), s.lastEventAt.getTime()]);

  await prisma.lessonPlaybackSummary.upsert({
    where: { studentId_lessonId: { studentId, lessonId } },
    create: { studentId, lessonId, courseId: lesson.courseId, durationSeconds: duration },
    update: {},
  });
  await prisma.lessonPlaybackSummary.update({
    where: { studentId_lessonId: { studentId, lessonId } },
    data: {
      durationSeconds: duration,
      uniqueCoveredSeconds: summary.uniqueCoveredSeconds,
      coveragePercent: summary.coveragePercent,
      observedPlaybackSeconds: summary.observedPlaybackSeconds,
      replaySeconds: summary.replaySeconds,
      activePlaybackSeconds: round2(trusted.reduce((a, s) => a + s.wallClockSeconds, 0)),
      hiddenPlaybackSeconds: round2(trusted.filter((s) => s.hidden).reduce((a, s) => a + (s.endSeconds - s.startSeconds), 0)),
      sessionsCount: sessions.length,
      seeksForward: fwd,
      seeksBackward: back,
      maxPlaybackRate: trusted.reduce((a, s) => Math.max(a, s.playbackRate), 1),
      suspiciousSegments: segments.length - trusted.length,
      coveredJson: { covered: summary.covered, replayed: summary.replayed } as Prisma.InputJsonValue,
      firstActivityAt: times.length ? new Date(Math.min(...times)) : null,
      lastActivityAt: times.length ? new Date(Math.max(...times)) : null,
      dirty: false,
      computedAt: new Date(),
    },
  });
}

/** Recompute dirty summaries (bounded). Used on admin read and by the background worker. */
export async function flushDirtySummaries(where: { studentId?: string } = {}, limit = 200): Promise<number> {
  const dirty = await prisma.lessonPlaybackSummary.findMany({
    where: { dirty: true, ...where },
    select: { studentId: true, lessonId: true },
    take: limit,
  });
  for (const d of dirty) {
    await recomputeLessonSummary(d.studentId, d.lessonId);
    // Professional track: watching the lesson is what completes it.
    const proven = await verifyLessonPlayback(d.studentId, d.lessonId);
    if (proven) await syncAutomaticQualificationSafe(proven.courseId, [d.studentId]);
  }
  return dirty.length;
}

/** Server-recorded learning action (authoritative, not browser telemetry). */
export async function recordServerLearningEvent(args: {
  studentId: string;
  type: string;
  courseId?: string | null;
  lessonId?: string | null;
  metadata?: Prisma.InputJsonValue;
  actorId?: string | null;
  source?: LearningEventSource;
}): Promise<void> {
  try {
    await prisma.learningEvent.create({
      data: {
        studentId: args.studentId,
        type: args.type,
        courseId: args.courseId ?? null,
        lessonId: args.lessonId ?? null,
        metadata: args.metadata,
        actorId: args.actorId ?? null,
        source: args.source ?? LearningEventSource.SERVER,
      },
    });
  } catch (e) {
    // Tracking must never break the learning action itself.
    console.error("[learning-event] failed to record", args.type, e instanceof Error ? e.message : e);
  }
}

/** Retention: delete raw browser playback events older than N days. Aggregates are kept. */
export async function purgeOldTelemetry(retentionDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  const r = await prisma.learningEvent.deleteMany({
    where: { source: LearningEventSource.BROWSER, receivedAt: { lt: cutoff } },
  });
  return r.count;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
