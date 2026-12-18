import type { Course } from "@prisma/client";
import type { Request } from "express";

import { AppError } from "../lib/AppError.js";
import { prisma } from "../lib/prisma.js";
import { writeAuditLog } from "./audit.service.js";
import {
  computePublishReadiness,
  publishReadinessMissingMessages,
} from "./courseReadiness.service.js";

/** Known production QA fixtures archived during cleanup — never re-publish. */
export const KNOWN_SYNTHETIC_COURSE_IDS = new Set<string>([
  "cmw8zxm2e000ao49ivdncm9ut", // progress-control-smoke
  "cmw7sth7f0001kw9c0pkels6h", // gemini-quality-proxy
  "cmw7rgl4v0009kwy4f9krbx5g", // gemini-live-smoke
]);

export const KNOWN_SYNTHETIC_COURSE_SLUGS = new Set<string>([
  "progress-control-smoke",
  "gemini-quality-proxy",
  "gemini-live-smoke",
]);

export const KNOWN_SYNTHETIC_COURSE_TITLES = new Set<string>([
  "progress control smoke course",
  "gemini quality proxy (synthetic)",
  "gemini live smoke course",
]);

/** Fixture actor emails used by live smoke scripts. */
export const SYNTHETIC_ACTOR_EMAIL_SUFFIXES = [
  "@studyzhouse.test",
  "@studyhouse-integration.test",
] as const;

export type SyntheticCourseGuardInput = {
  id?: string | null;
  title: string;
  slug: string;
  /** Optional actor/creator email for fixture-account detection. */
  actorEmail?: string | null;
};

/**
 * Detects established synthetic QA fixtures without broad educational keyword bans.
 * Production only — local/dev/test publishing of fixtures remains allowed.
 */
export function isSyntheticPublicCourseFixture(
  course: SyntheticCourseGuardInput,
): { blocked: true; reason: string } | { blocked: false } {
  const id = course.id?.trim() || "";
  if (id && KNOWN_SYNTHETIC_COURSE_IDS.has(id)) {
    return { blocked: true, reason: "known_fixture_id" };
  }

  const slug = course.slug.trim().toLowerCase();
  if (KNOWN_SYNTHETIC_COURSE_SLUGS.has(slug)) {
    return { blocked: true, reason: "known_fixture_slug" };
  }

  // Explicit fixture slug shapes used by StudyzHouse smoke scripts (not bare "smoke").
  if (
    /(?:^|-)(gemini-live-smoke|gemini-quality-proxy|progress-control-smoke)(?:-|$)/.test(
      slug,
    ) ||
    /(?:^|-)qa-smoke(?:-|$)/.test(slug) ||
    /(?:^|-)synthetic-fixture(?:-|$)/.test(slug)
  ) {
    return { blocked: true, reason: "fixture_slug_marker" };
  }

  const title = course.title.trim().toLowerCase();
  if (KNOWN_SYNTHETIC_COURSE_TITLES.has(title)) {
    return { blocked: true, reason: "known_fixture_title" };
  }

  const email = course.actorEmail?.trim().toLowerCase() || "";
  if (
    email &&
    SYNTHETIC_ACTOR_EMAIL_SUFFIXES.some((suffix) => email.endsWith(suffix))
  ) {
    return { blocked: true, reason: "synthetic_actor_email" };
  }

  return { blocked: false };
}

/**
 * Blocks publishing known QA/smoke fixtures on production.
 */
export function assertNotSyntheticPublicCourse(
  course: SyntheticCourseGuardInput,
): void {
  if (process.env.NODE_ENV !== "production") return;

  const verdict = isSyntheticPublicCourseFixture(course);
  if (!verdict.blocked) return;

  throw new AppError(
    "PUBLISH_BLOCKED_SYNTHETIC",
    "لا يمكن نشر كورسات الاختبار/الـ smoke على الإنتاج. استخدم قاعدة التطوير المعزولة.",
    400,
    { reason: verdict.reason },
  );
}

/**
 * يفرض قواعد النشر نفسها الواجهة — مع تسجيل تدقيق عند الرفض.
 * يُستدعى من POST .../publish ومن تحديث الكورس عند الانتقال إلى منشور.
 */
export async function enforcePublishReadinessForAdminCourse(input: {
  course: Course;
  actorId: string;
  req: Request;
}): Promise<void> {
  const actor = await prisma.user.findUnique({
    where: { id: input.actorId },
    select: { email: true },
  });

  assertNotSyntheticPublicCourse({
    id: input.course.id,
    title: input.course.title,
    slug: input.course.slug,
    actorEmail: actor?.email ?? null,
  });

  const sections = await prisma.courseSection.findMany({
    where: { courseId: input.course.id },
    include: { lessons: true },
    orderBy: { sortOrder: "asc" },
  });

  const readinessFlags = computePublishReadiness(input.course, sections);
  const missing = publishReadinessMissingMessages(input.course, readinessFlags);

  if (!readinessFlags.canPublish) {
    await writeAuditLog({
      actorId: input.actorId,
      action: "COURSE_PUBLISH_BLOCKED",
      entityType: "Course",
      entityId: input.course.id,
      metadata: { missing },
      req: input.req,
    });
    throw new AppError(
      "PUBLISH_READINESS",
      "لا يمكن نشر الكورس قبل اكتمال المحتوى",
      400,
      { missing },
    );
  }
}
