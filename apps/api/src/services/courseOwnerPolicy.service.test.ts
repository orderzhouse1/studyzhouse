import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  channelForHistoricalSale,
  channelForNewSale,
  netOutstanding,
  planSettlement,
  selectAgreement,
  splitRevenue,
} from "../lib/courseOwnerPolicy.js";

const d = (value: string) => new Prisma.Decimal(value);

describe("course owner money and attribution policy", () => {
  it("splits a company-sourced sale 30/70 in JOD fils", () => {
    const split = splitRevenue(d("10.000"), d("0.30"));
    expect(split.ownerAmount.toFixed(3)).toBe("3.000");
    expect(split.companyAmount.toFixed(3)).toBe("7.000");
  });

  it("splits an owner-sourced sale 50/50", () => {
    const split = splitRevenue(d("10.000"), d("0.50"));
    expect(split.ownerAmount.toFixed(3)).toBe("5.000");
    expect(split.companyAmount.toFixed(3)).toBe("5.000");
  });

  it("rounds half-up to 3 decimal places and keeps the parts equal to revenue", () => {
    const revenue = d("10.555");
    const split = splitRevenue(revenue, d("0.10"));
    expect(split.ownerAmount.toFixed(3)).toBe("1.056");
    expect(split.ownerAmount.add(split.companyAmount).toFixed(3)).toBe("10.555");
  });

  it("uses a course override and ignores a later agreement for an earlier snapshot", () => {
    const early = new Date("2026-01-01T00:00:00.000Z");
    const later = new Date("2026-06-01T00:00:00.000Z");
    const rows = [
      {
        id: "default-old",
        courseId: null,
        effectiveFrom: early,
        supersededAt: later,
        companySourcedOwnerRate: d("0.30"),
        ownerSourcedOwnerRate: d("0.50"),
      },
      {
        id: "default-new",
        courseId: null,
        effectiveFrom: later,
        supersededAt: null,
        companySourcedOwnerRate: d("0.10"),
        ownerSourcedOwnerRate: d("0.20"),
      },
      {
        id: "course",
        courseId: "course-1",
        effectiveFrom: later,
        supersededAt: null,
        companySourcedOwnerRate: d("0.40"),
        ownerSourcedOwnerRate: d("0.60"),
      },
    ];
    expect(selectAgreement(rows, "course-1", new Date("2026-03-01T00:00:00.000Z"))?.id).toBe(
      "default-old",
    );
    expect(selectAgreement(rows, "course-1", new Date("2026-07-01T00:00:00.000Z"))?.id).toBe(
      "course",
    );
    expect(selectAgreement(rows, "course-2", new Date("2026-07-01T00:00:00.000Z"))?.id).toBe(
      "default-new",
    );
  });

  it("does not invent company attribution for historical sales", () => {
    expect(channelForHistoricalSale()).toBe("UNKNOWN");
    expect(channelForNewSale(true)).toBe("OWNER_SOURCED");
    expect(channelForNewSale(false)).toBe("COMPANY_SOURCED");
  });

  it("rejects a settlement larger than outstanding and applies the rest in order", () => {
    const targets = [
      { id: "a", ownerAmount: d("3.000"), settledAmount: d("0.000"), createdAt: new Date("2026-01-01") },
      { id: "b", ownerAmount: d("5.000"), settledAmount: d("1.000"), createdAt: new Date("2026-02-01") },
    ];
    expect(planSettlement(targets, d("4.000")).map((line) => line.amount.toFixed(3))).toEqual([
      "3.000",
      "1.000",
    ]);
    expect(() => planSettlement(targets, d("20.000"))).toThrow("SETTLEMENT_EXCEEDS_OUTSTANDING");
  });

  it("keeps historical rows out of outstanding earnings", () => {
    const net = netOutstanding([
      { ownerAmount: d("3.000"), settledAmount: d("1.000"), counts: true },
      { ownerAmount: null, settledAmount: d("0"), counts: false },
    ]);
    expect(net.toFixed(3)).toBe("2.000");
  });
});
