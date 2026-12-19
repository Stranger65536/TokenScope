"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("./worker-fixture.json");
require("../app/src/main/assets/engine.js");
const { bounds, combine, dayCount, fields, historical, native, prepare, rate, report, shift, speed, valid } =
  globalThis.Metrics;

const now = new Date("2026-12-18T12:00:00Z");
const stats = fixture["/api/stats"];
const history = fixture["/api/history"];
const records = fixture["/api/devices"];
const hub = prepare(stats, history, records, now);

function assertSplit(v, input, read, write, out, unknown = 0) {
  assert.deepEqual([v.input, v.read, v.write, v.out, v.unknown], [input, read, write, out, unknown]);
  assert.equal(v.tokens, input + read + write + out + unknown);
}

function assertAxes(v) {
  for (const axis of [v.models, v.tools]) {
    const sum = combine(Object.values(axis));
    assert.equal(sum.tokens, v.tokens);
    assert.ok(Math.abs(sum.cost - v.cost) < 1e-10);
  }
}

test("Worker fixture — daily totals, per-model throughput, and session reasoning reconcile", () => {
  const r = report(hub, "today");
  assert.ok(hub.verified);
  assert.equal(r.today, "2026-12-18");
  assertSplit(r.total, 6000, 34000, 2000, 4000);
  assert.equal(r.total.cost, 0.098);
  assert.equal(rate(r.total), (34000 * 100) / 42000);
  assert.equal(speed(r.total), 40);
  assert.equal(speed(r.total.models["gpt-5"]), 50);
  assert.equal(speed(r.total.models["claude-sonnet-4-5"]), 25);
  assert.equal(r.messages, 15);
  assert.equal(r.activity, 450000);
  assert.equal(r.previous.tokens, 42000);
  assertAxes(r.total);
  const session = r.wire.sessions["codex:workstation-recent"];
  assert.equal(session.reasoningTokens, 1200);
  assertSplit(fields(session), 3000, 24000, 0, 3000);
  assert.equal(session.contextTokens, 21500); // A gauge, not additional usage.
  assert.equal(Object.keys(r.wire.projects).length, 2);
});

test("Worker fixture — daily, compact and live representations count each day once", () => {
  const r = report(hub, "last7");
  assert.deepEqual(
    r.days.map((d) => d.tokens),
    [46000, 0, 42000, 48000, 44000, 42000, 46000],
  );
  assert.equal(r.active, 6);
  assert.equal(r.activity, 2700000);
  assert.equal(r.messages, 90);
  assert.equal(r.total.cost, 0.604);
  assertSplit(r.total, 38000, 192000, 16000, 22000);
  assert.equal(r.total.models["gpt-5-mini"].tokens, 100000);
  assert.equal(r.total.tools.claude.tokens, 128000);
  assertAxes(r.total);
  assert.equal(report(hub, "month").total.tokens, 268000);
  assert.equal(report(hub, "week").total.tokens, 222000);
  assert.equal(report(hub, "yesterday").total.tokens, 42000);
  assert.equal(report(hub, "last30").previous.tokens, 44000);
  assert.equal(report(hub, "last90").total.tokens, 312000);
});

test("Worker fixture — monthly trend and lifetime use distinct levels of detail", () => {
  const r = report(hub, "allTime");
  assert.equal(r.total.tokens, 312000);
  assert.deepEqual(
    r.days.map((d) => [d.date, d.tokens]),
    [
      ["2026-11", 44000],
      ["2026-12", 268000],
    ],
  );
  assert.equal(r.active, 7);
  assert.equal(Object.keys(r.wire.sessions).length, 0);
  assert.equal(Object.keys(report(hub, "month").wire.sessions).length, 4);
  const partial = prepare(
    stats,
    { ...history, summary: { ...history.summary, activeDaysComplete: false } },
    null,
    now,
  );
  assert.equal(report(partial, "allTime").active, null);
  assert.equal(report(partial, "last7").previous, null);
  assert.ok(report(partial, "last7").notes.length);
});

test("Worker fixture — custom dates and equal-length comparisons are inclusive and device-scoped", () => {
  const range = { start: "2026-12-14", end: "2026-12-16" };
  const r = report(hub, "custom", range);
  assert.deepEqual(
    r.days.map((d) => d.date),
    ["2026-12-14", "2026-12-15", "2026-12-16"],
  );
  assert.equal(r.total.tokens, 134000);
  assert.equal(r.previous.tokens, 46000);
  const pc = report(hub, "custom", range, "workstation");
  const box = report(hub, "custom", range, "build-box");
  assert.equal(pc.total.tokens, 70000);
  assert.equal(box.total.tokens, 64000);
  assert.deepEqual(Object.keys(pc.total.tools), ["codex"]);
  assert.deepEqual(Object.keys(box.total.tools), ["claude"]);
  assert.equal(report(hub, "today", null, "workstation").total.tokens, 30000);
  assert.equal(report(hub, "month", null, "build-box").total.tokens, 128000);
});

test("Totals without component evidence stay unclassified. Explicit zeros retain known input.", () => {
  const bare = native({ totalTokens: 140, unpricedTokens: 70 });
  assertSplit(bare, 0, 0, 0, 0, 140);
  assert.equal(bare.unpriced, 70);
  assert.equal(rate(bare), null);
  assert.equal(speed(bare), null);
  const stale = historical({ tokens: 120, cacheReadTokens: 40, outputTokens: 30 });
  assertSplit(stale, 0, 40, 0, 30, 50);
  const exact = historical({ tokens: 80, outputTokens: 20, unclassifiedTokens: 0 });
  assertSplit(exact, 60, 0, 0, 20);
  const mixed = combine([stale, exact]);
  assertSplit(mixed, 60, 40, 0, 50, 50);
  assert.equal(rate(mixed), 40);
  assertSplit(fields({ totalTokens: 120, inputTokens: 60, outputTokens: 20 }), 60, 0, 0, 20, 40);
});

test("Sparse Worker unclassified maps mark only the named model and tool as incomplete", () => {
  const v = native({
    totalTokens: 100,
    capabilities: { tokenComponents: false },
    unclassifiedTokens: 20,
    outputTokens: 20,
    models: { a: 50, b: 50 },
    modelOutputs: { a: 10, b: 10 },
    modelUnclassifiedTokens: { a: 20 },
    clients: { x: 40, y: 60 },
    clientOutputs: { x: 10, y: 10 },
    clientUnclassifiedTokens: { y: 20 },
  });
  assertSplit(v, 60, 0, 0, 20, 20);
  assertSplit(v.models.a, 20, 0, 0, 10, 20);
  assertSplit(v.models.b, 40, 0, 0, 10);
  assertSplit(v.tools.x, 30, 0, 0, 10);
  assertSplit(v.tools.y, 30, 0, 0, 10, 20);
});

test("Incomplete model and client maps preserve totals and residual cost without assigning input", () => {
  const d = historical({
    tokens: 100,
    cost: 0.5,
    tokenComponentsAvailable: true,
    perModel: { known: { tokens: 20, cost: 0.2 } },
    perClient: { tool: { tokens: 60, cost: 0.4 } },
  });
  assertAxes(d);
  assertSplit(d.models.Unattributed, 0, 0, 0, 0, 80);
  assertSplit(d.tools.Unattributed, 0, 0, 0, 0, 40);
  const tricky = native({ totalTokens: 100, models: { constructor: 40, Unattributed: 20 } });
  assert.equal(tricky.models.constructor.tokens, 40);
  assert.equal(tricky.models.Unattributed.tokens, 20);
  assertAxes(tricky);
});

test("Malformed or overlapping counter values cannot push components over the total", () => {
  const malformed = {
    totalTokens: 50,
    cacheReadTokens: 35,
    cacheWriteTokens: 25,
    outputTokens: 100,
    unclassifiedTokens: 6,
    unpricedTokens: 500,
  };
  assertSplit(fields(malformed), 0, 35, 15, 0);
  assert.equal(fields(malformed).unpriced, 50);
  assertSplit(fields({ tokens: 10, cacheReadTokens: -2, outputTokens: Infinity }), 0, 0, 0, 0, 10);
  assert.equal(rate(fields({ tokens: 10, outputTokens: 10 })), null);
});

test("Unavailable daily history is distinct from an idle day or a native period", () => {
  const noHistory = prepare(stats, null, null, now);
  assert.equal(report(noHistory, "last7").total, null);
  assert.ok(report(noHistory, "last7").notes.length);
  assert.equal(report(noHistory, "today").total.tokens, 46000);
  assert.equal(report(noHistory, "month").total.tokens, 268000);
  const diagnostics = prepare(
    {
      ...stats,
      sessionDetailsOmitted: { today: 3 },
      periodProjectsOmitted: { month: 2 },
      projectsIncomplete: true,
    },
    history,
    records,
    now,
  );
  assert.equal(report(diagnostics, "today").omitted, 3);
  assert.equal(report(diagnostics, "month").omitted, 0);
  assert.ok(report(diagnostics, "month").incomplete);
  assert.ok(report(diagnostics, "allTime").incomplete);
});

test("A device-local window expires exactly at its boundary, preserving history and lifetime", () => {
  const next = prepare(stats, history, records, new Date("2026-12-19T00:00:00Z"));
  const today = report(next, "today", null, "workstation");
  assert.equal(today.total.tokens, 0);
  assert.ok(today.notes.length);
  assert.equal(report(next, "yesterday", null, "workstation").total.tokens, 30000);
  assert.equal(report(next, "month", null, "workstation").total.tokens, 140000);
  assert.equal(report(next, "allTime", null, "workstation").total.tokens, 160000);
});

test("Live usage is assigned once to each device’s local date across time zones", () => {
  const devices = [
    {
      deviceId: "west",
      periodWindows: { today: { key: "2026-12-18", endsAt: "2026-12-19T08:00Z" } },
      periods: { today: { totalTokens: 20 } },
    },
    {
      deviceId: "east",
      periodWindows: { today: { key: "2026-12-19", endsAt: "2026-12-19T15:00Z" } },
      periods: { today: { totalTokens: 30 } },
    },
  ];
  const records = devices.map((d) => ({
    deviceId: d.deviceId,
    historyAvailable: true,
    history: { daily: [{ date: d.periodWindows.today.key, tokens: 10 }] },
  }));
  const p = prepare(
    { devices, periods: { today: { totalTokens: 50 } } },
    null,
    { devices: records },
    new Date("2026-12-18T22:00Z"),
  );
  const r = report(p, "last7");
  assert.deepEqual(
    r.days.slice(-2).map((d) => d.tokens),
    [20, 30],
  );
  assert.equal(r.total.tokens, 50);
  assert.ok(r.notes.length);
});

test("Calendar calculations cross DST, leap dates, month and year boundaries without losing days", () => {
  assert.equal(valid("2025-02-29"), false);
  assert.equal(valid("2024-02-29"), true);
  assert.equal(shift("2024-03-01", -1), "2024-02-29");
  assert.equal(dayCount("2026-03-06", "2026-03-10"), 5);
  assert.deepEqual(bounds("week", "2026-01-01"), { start: "2025-12-29", end: "2026-01-01" });
  assert.deepEqual(bounds("last7", "2026-01-01"), { start: "2025-12-26", end: "2026-01-01" });
  assert.deepEqual(bounds("month", "2026-01-01"), { start: "2026-01-01", end: "2026-01-01" });
});

test("Reversed and oversized custom ranges never show zero as a measured result", () => {
  assert.equal(report(hub, "custom", { start: "2026-12-17", end: "2026-12-14" }).total, null);
  assert.equal(report(hub, "custom", { start: "2024-12-17", end: "2026-12-14" }).total, null);
});
