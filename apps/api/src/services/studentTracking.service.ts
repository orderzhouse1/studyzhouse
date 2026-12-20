import { LessonStatus, Prisma, UserRole } from "@prisma/client";

import { AppError } from "../lib/AppError.js";
import { summarizeCoverage } from "../lib/playbackIntervals.js";
import { prisma } from "../lib/prisma.js";
import { flushDirtySummaries } from "./learningTelemetry.service.js";
import { computeQualificationForCourse } from "./qualification.service.js";

/** Telemetry started on this date; activity before it is "historical data unavailable". */
export function telemetryEpoch(): Date | null {
  const v = process.env.LEARNING_TELEMETRY_EPOCH;
  return v ? new Date(v) : null;
}

export async function searchStudents(params: { q?: string; courseId?: string; enrollmentStatus?: string; page: number; pageSize: number }) {
  const q = params.q?.trim();
  const where: Prisma.UserWhereInput = {
    role: UserRole.STUDENT,
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { id: q },
          ],
        }
      : {}),
    ...(params.courseId || params.enrollmentStatus
      ? {
          enrollments: {
            some: {
              ...(params.courseId ? { courseId: params.courseId } : {}),
              ...(params.enrollmentStatus ? { status: params.enrollmentStatus as Prisma.EnumEnrollmentStatusFilter["equals"] } : {}),
            },
          },
        }
      : {}),
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      select: { id: true, fullName: true, email: true, phone: true, status: true, createdAt: true, lastLoginAt: true, _count: { select: { enrollments: true } } },
    }),
  ]);
  const ids = users.map((u) => u.id);
  const last = ids.length
    ? await prisma.learningEvent.groupBy({ by: ["studentId"], where: { studentId: { in: ids } }, _max: { receivedAt: true } })
    : [];
  const lastMap = new Map(last.map((l) => [l.studentId, l._max.receivedAt]));
  return {
    total,
    page: params.page,
    pageSize: params.pageSize,
    items: users.map((u) => ({ ...u, enrollmentsCount: u._count.enrollments, lastActivityAt: lastMap.get(u.id) ?? null, _count: undefined })),
  };
}

export async function getStudentOverview(studentId: string) {
  const user = await prisma.user.findFirst({
    where: { id: studentId, role: UserRole.STUDENT },
    select: { id: true, fullName: true, email: true, phone: true, status: true, createdAt: true, lastLoginAt: true },
  });
  if (!user) throw new AppError("NOT_FOUND", "الطالب غير موجود.", 404);
  await flushDirtySummaries({ studentId }, 500);

  const enrollments = await prisma.enrollment.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    include: { course: { select: { id: true, title: true, slug: true, status: true } } },
  });
  const courseIds = enrollments.map((e) => e.courseId);
  const [lessonCounts, progress, summaries, opened, attempts, practical, certs, lastEvents] = await Promise.all([
    prisma.lesson.groupBy({ by: ["courseId"], where: { courseId: { in: courseIds }, status: LessonStatus.PUBLISHED }, _count: true }),
    prisma.lessonProgress.findMany({ where: { studentId, courseId: { in: courseIds } }, select: { courseId: true, isCompleted: true, adminCompleted: true } }),
    prisma.lessonPlaybackSummary.findMany({ where: { studentId, courseId: { in: courseIds } } }),
    prisma.learningEvent.groupBy({ by: ["courseId", "lessonId"], where: { studentId, type: "LESSON_OPENED" } }),
    prisma.assessmentAttempt.findMany({ where: { studentId, courseId: { in: courseIds } }, select: { courseId: true, status: true, passed: true, score: true, assessment: { select: { scope: true } } } }),
    prisma.practicalSubmission.findMany({ where: { studentId, courseId: { in: courseIds } }, select: { courseId: true, assignmentId: true, status: true } }),
    prisma.certificate.findMany({ where: { studentId }, select: { id: true, courseId: true, certificateNumber: true, status: true, issuedAt: true, revokedAt: true } }),
    prisma.learningEvent.groupBy({ by: ["courseId"], where: { studentId, courseId: { in: courseIds } }, _max: { receivedAt: true } }),
  ]);
  const quals = new Map<string, Awaited<ReturnType<typeof computeQualificationForCourse>> extends Map<string, infer V> ? V : never>();
  for (const cid of courseIds) {
    const r = await computeQualificationForCourse(cid, [studentId]);
    quals.set(cid, r.get(studentId)!);
  }

  const courses = enrollments.map((e) => {
    const cid = e.courseId;
    const sums = summaries.filter((s) => s.courseId === cid);
    const totalDur = sums.reduce((a, s) => a + s.durationSeconds, 0);
    const covered = sums.reduce((a, s) => a + s.uniqueCoveredSeconds, 0);
    const prog = progress.filter((p) => p.courseId === cid);
    const att = attempts.filter((a) => a.courseId === cid);
    const pr = practical.filter((p) => p.courseId === cid);
    const q = quals.get(cid)!;
    return {
      enrollmentId: e.id,
      course: e.course,
      enrollmentStatus: e.status,
      enrolledAt: e.createdAt,
      completedAt: e.completedAt,
      academicProgressPercent: e.progressPercent,
      lessonsTotal: lessonCounts.find((l) => l.courseId === cid)?._count ?? 0,
      lessonsCompleted: prog.filter((p) => p.isCompleted && !p.adminCompleted).length,
      lessonsAdminCompleted: prog.filter((p) => p.adminCompleted).length,
      lessonsOpened: opened.filter((o) => o.courseId === cid).length,
      lessonsWithPlayback: sums.filter((s) => s.uniqueCoveredSeconds > 0).length,
      observedPlaybackSeconds: Math.round(sums.reduce((a, s) => a + s.observedPlaybackSeconds, 0)),
      activePlaybackSeconds: Math.round(sums.reduce((a, s) => a + s.activePlaybackSeconds, 0)),
      uniqueCoveredSeconds: Math.round(covered),
      /** Coverage over lessons that have any telemetry; null when none exists. */
      videoCoveragePercent: totalDur > 0 ? Math.round((covered / totalDur) * 1000) / 10 : null,
      quizzes: { attempted: att.filter((a) => a.assessment.scope === "LESSON_QUIZ").length, passed: att.filter((a) => a.assessment.scope === "LESSON_QUIZ" && a.passed).length },
      finalAssessment: { attempts: att.filter((a) => a.assessment.scope === "COURSE_FINAL").length, passedAt: e.courseFinalPassedAt },
      assignments: { submitted: new Set(pr.map((p) => p.assignmentId)).size, passed: new Set(pr.filter((p) => p.status === "PASSED").map((p) => p.assignmentId)).size },
      qualification: { status: q.status, missingRequired: q.missingRequired.length, failedRequired: q.failedRequired.length },
      certificate: certs.find((c) => c.courseId === cid) ?? null,
      lastActivityAt: lastEvents.find((l) => l.courseId === cid)?._max.receivedAt ?? null,
    };
  });

  return {
    student: user,
    telemetryEpoch: telemetryEpoch(),
    totals: {
      enrolledCourses: courses.length,
      completedCourses: courses.filter((c) => c.completedAt).length,
      inProgressCourses: courses.filter((c) => !c.completedAt).length,
      observedPlaybackSeconds: courses.reduce((a, c) => a + c.observedPlaybackSeconds, 0),
      uniqueCoveredSeconds: courses.reduce((a, c) => a + c.uniqueCoveredSeconds, 0),
      quizzesAttempted: courses.reduce((a, c) => a + c.quizzes.attempted, 0),
      quizzesPassed: courses.reduce((a, c) => a + c.quizzes.passed, 0),
      assignmentsSubmitted: courses.reduce((a, c) => a + c.assignments.submitted, 0),
      assignmentsPassed: courses.reduce((a, c) => a + c.assignments.passed, 0),
      certificates: certs.filter((c) => c.status === "ACTIVE").length,
      lastActivityAt: lastEvents.reduce<Date | null>((a, l) => (l._max.receivedAt && (!a || l._max.receivedAt > a) ? l._max.receivedAt : a), null),
    },
    courses,
  };
}

export async function getStudentCourseDetail(studentId: string, courseId: string) {
  const enrollment = await prisma.enrollment.findUnique({ where: { studentId_courseId: { studentId, courseId } }, include: { course: { select: { id: true, title: true } } } });
  if (!enrollment) throw new AppError("NOT_FOUND", "الطالب غير مسجّل في هذا الكورس.", 404);
  await flushDirtySummaries({ studentId }, 500);
  const [lessons, progress, summaries, segments, opened, quizAttempts, assignments, submissions, qual] = await Promise.all([
    prisma.lesson.findMany({
      where: { courseId, status: LessonStatus.PUBLISHED },
      orderBy: [{ section: { sortOrder: "asc" } }, { sortOrder: "asc" }],
      select: { id: true, title: true, durationSeconds: true, youtubeVideoId: true, section: { select: { title: true } } },
    }),
    prisma.lessonProgress.findMany({ where: { studentId, courseId } }),
    prisma.lessonPlaybackSummary.findMany({ where: { studentId, courseId } }),
    prisma.playbackSegment.findMany({
      where: { studentId, session: { courseId } },
      select: { lessonId: true, sessionId: true, startSeconds: true, endSeconds: true, playbackRate: true, hidden: true, suspicious: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 20_000,
    }),
    prisma.learningEvent.findMany({ where: { studentId, courseId, type: "LESSON_OPENED" }, select: { lessonId: true, receivedAt: true }, orderBy: { receivedAt: "asc" } }),
    prisma.assessmentAttempt.findMany({ where: { studentId, courseId, lessonId: { not: null } }, select: { lessonId: true, status: true, score: true, passed: true, submittedAt: true } }),
    prisma.practicalAssignment.findMany({ where: { courseId, status: "PUBLISHED" }, select: { id: true, lessonId: true, title: true } }),
    prisma.practicalSubmission.findMany({ where: { studentId, courseId }, select: { assignmentId: true, attemptNo: true, status: true, finalScore: true, createdAt: true } }),
    computeQualificationForCourse(courseId, [studentId]),
  ]);
  const adminIds = [...new Set(progress.map((p) => p.adminCompletedById).filter(Boolean))] as string[];
  const admins = adminIds.length ? await prisma.user.findMany({ where: { id: { in: adminIds } }, select: { id: true, fullName: true } }) : [];
  const epoch = telemetryEpoch();

  return {
    enrollment: { id: enrollment.id, status: enrollment.status, createdAt: enrollment.createdAt, progressPercent: enrollment.progressPercent, course: enrollment.course },
    telemetryEpoch: epoch,
    qualification: qual.get(studentId)!,
    lessons: lessons.map((l) => {
      const p = progress.find((x) => x.lessonId === l.id);
      const s = summaries.find((x) => x.lessonId === l.id);
      const segs = segments.filter((x) => x.lessonId === l.id);
      const trusted = segs.filter((x) => !x.suspicious);
      const duration = s?.durationSeconds || l.durationSeconds || 0;
      const cov = summarizeCoverage(trusted.map((x) => ({ start: x.startSeconds, end: x.endSeconds })), duration);
      const hasTelemetry = segs.length > 0 || opened.some((o) => o.lessonId === l.id);
      const completedBeforeTracking = !!p?.completedAt && !!epoch && p.completedAt < epoch;
      return {
        lessonId: l.id,
        title: l.title,
        sectionTitle: l.section?.title ?? null,
        durationSeconds: duration || null,
        trackingState: hasTelemetry ? "TRACKED" : completedBeforeTracking ? "HISTORICAL_UNAVAILABLE" : !l.youtubeVideoId ? "NO_VIDEO" : "NO_TELEMETRY",
        completion: p
          ? {
              isCompleted: p.isCompleted,
              completedAt: p.completedAt,
              adminCompleted: p.adminCompleted,
              adminCompletedBy: admins.find((a) => a.id === p.adminCompletedById)?.fullName ?? null,
            }
          : null,
        firstOpenedAt: opened.find((o) => o.lessonId === l.id)?.receivedAt ?? null,
        playback: {
          uniqueCoveredSeconds: cov.uniqueCoveredSeconds,
          coveragePercent: cov.coveragePercent,
          observedPlaybackSeconds: cov.observedPlaybackSeconds,
          replaySeconds: cov.replaySeconds,
          activePlaybackSeconds: s?.activePlaybackSeconds ?? 0,
          hiddenPlaybackSeconds: s?.hiddenPlaybackSeconds ?? 0,
          sessionsCount: s?.sessionsCount ?? 0,
          seeksForward: s?.seeksForward ?? 0,
          seeksBackward: s?.seeksBackward ?? 0,
          maxPlaybackRate: s?.maxPlaybackRate ?? null,
          suspiciousSegments: segs.length - trusted.length,
          covered: cov.covered,
          unobserved: duration > 0 ? cov.unobserved : [],
          replayed: cov.replayed,
          firstActivityAt: s?.firstActivityAt ?? null,
          lastActivityAt: s?.lastActivityAt ?? null,
          segments: segs.slice(-200).map((x) => ({ sessionId: x.sessionId, start: x.startSeconds, end: x.endSeconds, rate: x.playbackRate, hidden: x.hidden, suspicious: x.suspicious, at: x.createdAt })),
        },
        quizzes: quizAttempts.filter((q) => q.lessonId === l.id),
        assignments: assignments
          .filter((a) => a.lessonId === l.id)
          .map((a) => {
            const mine = submissions.filter((s) => s.assignmentId === a.id).sort((x, y) => x.attemptNo - y.attemptNo);
            return { id: a.id, title: a.title, attempts: mine.length, latest: mine[mine.length - 1] ?? null, best: mine.reduce<number | null>((b, s) => (s.finalScore != null && (b == null || s.finalScore > b) ? s.finalScore : b), null) };
          }),
      };
    }),
  };
}

export type TimelineItem = {
  id: string;
  at: Date;
  type: string;
  source: "BROWSER" | "SERVER" | "ADMIN" | "RECORD";
  courseId: string | null;
  lessonId: string | null;
  detail: Record<string, unknown>;
};

export async function getStudentTimeline(params: {
  studentId: string;
  courseId?: string;
  lessonId?: string;
  types?: string[];
  from?: Date;
  to?: Date;
  before?: Date;
  limit: number;
  includeHeartbeats?: boolean;
}): Promise<{ items: TimelineItem[]; nextBefore: string | null }> {
  const { studentId, courseId, lessonId, limit } = params;
  const upper = params.before ?? params.to;
  const range = { ...(params.from ? { gte: params.from } : {}), ...(upper ? { lt: upper } : {}) };
  const wantType = (t: string) => !params.types?.length || params.types.includes(t);
  const lessonFilter = lessonId ? { lessonId } : {};
  const courseFilter = courseId ? { courseId } : {};

  const [events, progress, attempts, certs, enrollments] = await Promise.all([
    prisma.learningEvent.findMany({
      where: {
        studentId,
        ...courseFilter,
        ...lessonFilter,
        ...(Object.keys(range).length ? { receivedAt: range } : {}),
        ...(params.types?.length ? { type: { in: params.types } } : params.includeHeartbeats ? {} : { type: { not: "VIDEO_HEARTBEAT" } }),
      },
      orderBy: { receivedAt: "desc" },
      take: limit,
    }),
    wantType("LESSON_COMPLETED") || wantType("ADMIN_LESSON_COMPLETED")
      ? prisma.lessonProgress.findMany({ where: { studentId, ...courseFilter, ...lessonFilter, completedAt: { not: null, ...range } }, orderBy: { completedAt: "desc" }, take: limit })
      : [],
    wantType("QUIZ_ATTEMPT") && !lessonId
      ? prisma.assessmentAttempt.findMany({ where: { studentId, ...courseFilter, startedAt: range }, include: { assessment: { select: { title: true, scope: true } } }, orderBy: { startedAt: "desc" }, take: limit })
      : lessonId && wantType("QUIZ_ATTEMPT")
        ? prisma.assessmentAttempt.findMany({ where: { studentId, lessonId, startedAt: range }, include: { assessment: { select: { title: true, scope: true } } }, orderBy: { startedAt: "desc" }, take: limit })
        : [],
    wantType("CERTIFICATE") && !lessonId ? prisma.certificate.findMany({ where: { studentId, ...courseFilter, issuedAt: range }, take: limit }) : [],
    wantType("ENROLLED") && !lessonId ? prisma.enrollment.findMany({ where: { studentId, ...courseFilter, createdAt: range }, take: limit }) : [],
  ]);

  const items: TimelineItem[] = [
    ...events.map<TimelineItem>((e) => ({
      id: e.id,
      at: e.receivedAt,
      type: e.type,
      source: e.source,
      courseId: e.courseId,
      lessonId: e.lessonId,
      detail: { position: e.positionSeconds, prevPosition: e.prevPosition, rate: e.playbackRate, visibility: e.visibility, clientTs: e.clientTs, sessionId: e.sessionId, ...(e.metadata as object | null) },
    })),
    ...progress.map<TimelineItem>((p) => ({
      id: `lp:${p.id}`,
      at: p.completedAt!,
      type: p.adminCompleted ? "ADMIN_LESSON_COMPLETED" : "LESSON_COMPLETED",
      source: p.adminCompleted ? "ADMIN" : "RECORD",
      courseId: p.courseId,
      lessonId: p.lessonId,
      detail: { adminCompletedById: p.adminCompletedById },
    })),
    ...attempts.map<TimelineItem>((a) => ({
      id: `qa:${a.id}`,
      at: a.submittedAt ?? a.startedAt,
      type: a.assessment.scope === "COURSE_FINAL" ? "FINAL_ASSESSMENT_ATTEMPT" : "QUIZ_ATTEMPT",
      source: "RECORD",
      courseId: a.courseId,
      lessonId: a.lessonId,
      detail: { title: a.assessment.title, status: a.status, score: a.score, passed: a.passed, attemptNumber: a.attemptNumber, startedAt: a.startedAt },
    })),
    ...certs.map<TimelineItem>((c) => ({
      id: `cert:${c.id}`,
      at: c.revokedAt ?? c.issuedAt,
      type: c.status === "REVOKED" ? "CERTIFICATE_REVOKED" : "CERTIFICATE_ISSUED",
      source: "RECORD",
      courseId: c.courseId,
      lessonId: null,
      detail: { certificateNumber: c.certificateNumber, revokedReason: c.revokedReason },
    })),
    ...enrollments.map<TimelineItem>((e) => ({ id: `en:${e.id}`, at: e.createdAt, type: "ENROLLED", source: "RECORD", courseId: e.courseId, lessonId: null, detail: { source: e.source, status: e.status } })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);

  return { items, nextBefore: items.length === limit ? items[items.length - 1].at.toISOString() : null };
}

const CSV_HEADER = ["timestamp_utc", "type", "source", "course_id", "lesson_id", "details"];

export function timelineToCsv(items: TimelineItem[], meta: { generatedAt: Date; studentId: string; epoch: Date | null }): string {
  const esc = (v: unknown) => {
    const raw = v == null ? "" : typeof v === "string" ? v : JSON.stringify(v);
    // Neutralize spreadsheet formulas (CSV injection): a leading = + - @ tab or CR is made literal.
    const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    `# StudyzHouse learning activity report; student=${meta.studentId}; generated_utc=${meta.generatedAt.toISOString()}`,
    `# Telemetry since: ${meta.epoch ? meta.epoch.toISOString() : "unknown"}. Browser-observed playback is not proof of attention; missing telemetry is not evidence of non-viewing.`,
    CSV_HEADER.join(","),
    ...items.map((i) => [i.at.toISOString(), i.type, i.source, i.courseId, i.lessonId, i.detail].map(esc).join(",")),
  ];
  return "\uFEFF" + lines.join("\n");
}
