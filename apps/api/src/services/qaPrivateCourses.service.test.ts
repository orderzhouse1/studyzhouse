import { afterEach, describe, expect, it } from "vitest";
import { studentCanAccessCourse, studentCourseWhere } from "../lib/qaPrivateCourses.js";

describe("QA private courses", () => {
  afterEach(() => {
    delete process.env.QA_PRIVATE_COURSE_IDS;
  });
  it("only allows published courses by default", () => {
    expect(studentCourseWhere()).toEqual({ status: "PUBLISHED" });
    expect(studentCanAccessCourse({ id: "c1", status: "PUBLISHED" })).toBe(true);
    expect(studentCanAccessCourse({ id: "c1", status: "ARCHIVED" })).toBe(false);
    expect(studentCanAccessCourse({ id: "c1", status: "DRAFT" })).toBe(false);
  });
  it("opens only allowlisted archived courses, never drafts", () => {
    process.env.QA_PRIVATE_COURSE_IDS = " qa1 , qa2 ";
    expect(studentCanAccessCourse({ id: "qa1", status: "ARCHIVED" })).toBe(true);
    expect(studentCanAccessCourse({ id: "qa1", status: "DRAFT" })).toBe(false);
    expect(studentCanAccessCourse({ id: "other", status: "ARCHIVED" })).toBe(false);
    expect(studentCourseWhere()).toEqual({
      OR: [{ status: "PUBLISHED" }, { status: "ARCHIVED", id: { in: ["qa1", "qa2"] } }],
    });
  });
});
