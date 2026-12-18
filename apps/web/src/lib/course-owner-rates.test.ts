import assert from "node:assert/strict";
import test from "node:test";

import {
  formatOwnerPercent,
  hypotheticalSplit,
  ownerPercentToRate,
  rateToOwnerPercent,
} from "./course-owner-rates";

test("30% is stored as 0.30 and 50% as 0.50", () => {
  assert.equal(ownerPercentToRate(30), "0.300000");
  assert.equal(ownerPercentToRate(50), "0.500000");
  assert.equal(ownerPercentToRate(0), "0.000000");
  assert.equal(ownerPercentToRate(100), "1.000000");
});

test("stored rates display as percentages", () => {
  assert.equal(formatOwnerPercent("0.300000"), "30%");
  assert.equal(formatOwnerPercent("0.500000"), "50%");
  assert.equal(rateToOwnerPercent("0.300000"), 30);
});

test("a labeled 100 JOD example uses the owner percent", () => {
  assert.deepEqual(hypotheticalSplit(30), { owner: "30.000", company: "70.000" });
  assert.deepEqual(hypotheticalSplit(50), { owner: "50.000", company: "50.000" });
});

test("values outside 0-100 are rejected", () => {
  assert.throws(() => ownerPercentToRate(3000), /PERCENT_RANGE/);
  assert.throws(() => ownerPercentToRate(-1), /PERCENT_RANGE/);
});
