import assert from "node:assert/strict";
import test from "node:test";

import {
  addJod,
  filterSales,
  formatJod,
  formatRate,
  historicalNotice,
  presetBounds,
  saleStatus,
  type SaleRow,
} from "./course-owner-dashboard-ui";

const sale = (patch: Partial<SaleRow>): SaleRow => ({
  reference: "CLIQ-1",
  occurredAt: "2026-12-01T10:00:00.000Z",
  courseId: "course-1",
  courseTitle: "n8n",
  paymentChannel: "CLIQ",
  sourceChannel: "UNKNOWN",
  attributionReason: "historical_unverified",
  paymentStatus: "APPROVED",
  revenueAmount: "25.000",
  ownerRate: null,
  ownerAmount: null,
  refundAmount: null,
  earningsBasis: null,
  proceedsVerified: false,
  historical: true,
  ...patch,
});

test("money stays at three decimal places", () => {
  assert.equal(formatJod("25"), "25.000 JOD");
  assert.equal(addJod("0.000", "1.056"), "1.056");
  assert.equal(formatRate("0.3000"), "30%");
  assert.equal(formatRate("0.5000"), "50%");
});

test("a historical confirmed sale is unattributed and explained", () => {
  assert.equal(saleStatus(sale({})), "unattributed");
  assert.equal(historicalNotice(1), "لديك عملية بيع مؤكدة لم يُوثق مصدرها بعد، ولذلك لم تُحتسب ضمن مستحقاتك.");
});

test("estimated Apple proceeds are not treated as company sales", () => {
  assert.equal(
    saleStatus(sale({ paymentChannel: "APPLE_IAP", sourceChannel: "COMPANY_SOURCED", historical: false, ownerAmount: "5.000", proceedsVerified: false })),
    "estimated",
  );
});

test("filters narrow the table without changing the row amounts", () => {
  const rows = [
    sale({ reference: "A", sourceChannel: "UNKNOWN" }),
    sale({ reference: "B", sourceChannel: "OWNER_SOURCED", historical: false, ownerAmount: "12.500", ownerRate: "0.5000", proceedsVerified: true, occurredAt: "2026-11-01T00:00:00.000Z" }),
  ];
  const filtered = filterSales(rows, { courseId: "", from: "2026-11-15", to: "2026-12-31", source: "", status: "" });
  assert.deepEqual(filtered.map((row) => row.reference), ["A"]);
  assert.equal(filtered[0]?.revenueAmount, "25.000");
});

test("year preset starts on the first day of the year", () => {
  assert.deepEqual(presetBounds("year", new Date(2026, 11, 8)), { from: "2026-01-01", to: "2026-12-08" });
});
