import test from "node:test";
import assert from "node:assert/strict";
import { formatReceiptNumber, getJakartaDateKey, getJakartaDayRange } from "./receipt.js";
import { hashPin, verifyPin } from "./pin.js";

test("formatReceiptNumber formats WRG-YYMMDD-NNN", () => {
  assert.equal(formatReceiptNumber("261204", 1), "WRG-261204-001");
  assert.equal(formatReceiptNumber("261204", 42), "WRG-261204-042");
  assert.equal(formatReceiptNumber("261204", 123), "WRG-261204-123");
});

test("getJakartaDateKey uses Asia/Jakarta timezone", () => {
  // 2026-12-04T18:00:00Z is 2026-12-05T01:00:00+07:00
  const date = new Date("2026-12-04T18:00:00.000Z");
  assert.equal(getJakartaDateKey(date), "261205");
});

test("getJakartaDayRange returns 24h UTC window aligned to +07:00", () => {
  const { start, end, dateStr } = getJakartaDayRange("2026-12-04");
  assert.equal(dateStr, "2026-12-04");
  assert.equal(start.toISOString(), "2026-12-03T17:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-04T17:00:00.000Z");
});

test("hashPin and verifyPin validate correctly", () => {
  const hash = hashPin("123456");
  assert.equal(verifyPin("123456", hash), true);
  assert.equal(verifyPin("654321", hash), false);
  assert.equal(verifyPin("123456", null), false);
});
