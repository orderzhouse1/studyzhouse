import { describe, expect, it } from "vitest";
import { timelineToCsv } from "./studentTracking.service.js";

describe("tracking CSV export", () => {
  it("neutralizes spreadsheet formulas and quotes delimiters", () => {
    const at = new Date("2026-12-20T10:00:00Z");
    const csv = timelineToCsv(
      [
        { at, type: "LESSON_OPENED", source: "server", courseId: "c1", lessonId: "l1", detail: "=HYPERLINK(\"http://x\")" },
        { at, type: "LESSON_OPENED", source: "server", courseId: "c1", lessonId: "l1", detail: "+1,2" },
        { at, type: "LESSON_OPENED", source: "server", courseId: "c1", lessonId: "l1", detail: "@SUM(A1)" },
        { at, type: "LESSON_OPENED", source: "server", courseId: "c1", lessonId: "l1", detail: { position: 12 } },
      ] as never,
      { generatedAt: at, studentId: "s1", epoch: null },
    );
    const rows = csv.split("\n").slice(3);
    expect(rows[0].endsWith(`"'=HYPERLINK(""http://x"")"`)).toBe(true);
    expect(rows[1].endsWith(`"'+1,2"`)).toBe(true);
    expect(rows[2].endsWith(`'@SUM(A1)`)).toBe(true);
    expect(rows[3]).toContain(`"{""position"":12}"`);
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });
});
