"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
if (!globalThis.crypto) globalThis.crypto = webcrypto;
require("../app/src/main/assets/ranges.js");
const { load, allProjects } = globalThis.RangeClient;
const start = "2026-11-30",
  end = "2026-12-01";
const id = "Studio A & B/1";
const revision = "49655439-45f4-40e1-8831-298505a88b28";
const observedAt = end + "T12:00:00Z";
const device = { deviceId: id, updatedAt: observedAt, displayName: "Work" };
const stats = { devices: [device], fixedRangeRevisions: { [id]: revision } };
const project = (n) => ({
  label: "Demo",
  tokens: n,
  costUsd: n / 100,
  clients: { codex: n },
  models: { mx: n },
});

function sample() {
  const ranges = {},
    pages = [];
  for (const [i, day] of [start, end].entries()) {
    const totalTokens = 100 + 100 * i;
    const components = {
      totalTokens,
      inputTokens: totalTokens - 10,
      cacheReadTokens: 3,
      cacheWriteTokens: 2,
      outputTokens: 5,
    };
    const session = {
      client: "codex",
      sessionId: "task",
      ...components,
      costUsd: 0.5,
      reasoningTokens: 2,
      messageCount: 4,
      timedDurationMs: 100,
      timedOutputTokens: 5,
      models: { mx: totalTokens },
      modelCosts: { mx: 0.5 },
      modelTokenComponents: { mx: components },
      providers: { openai: totalTokens },
      startedAt: day + "T06:00:00Z",
      lastUsedAt: day + "T08:00:00Z",
      turnEnded: i === 0,
      contextTokens: 1000 + i,
      contextWindow: 5000,
      projectLabel: "Demo",
    };
    ranges[day] = {
      firstPage: pages.length,
      pageCount: 2,
      start: day,
      end: day,
      totals: { totalTokens },
      sessions: 1,
      projects: 1,
    };
    pages.push([[day, "sessions", "codex:task", session]], [[day, "projects", "demo", project(totalTokens)]]);
  }
  return { index: { ranges, revision, observedAt, pageCount: pages.length }, pages };
}

function hub(samples) {
  return async (path) => {
    const url = new URL(path, "https://worker.invalid");
    const p = url.searchParams;
    const { index, pages } = samples[p.get("deviceId")];
    if (index.ranges) {
      assert.equal(url.pathname, "/api/fixed-ranges");
      assert.equal(p.get("daily"), "1");
    } else assert.equal(url.pathname, "/api/all-time-projects");
    if (!p.has("page")) return index;
    assert.equal(p.get("revision"), index.revision);
    const rows = pages[Number(p.get("page"))];
    if (!rows) throw new Error("HTTP 404");
    return { rows };
  };
}

test("daily pages merge one accounting session across dates, without summing snapshot fields", async () => {
  const result = await load(stats, start, end, hub({ [id]: sample() }));
  assert.equal(result.partial, false);
  assert.equal(result.periods.length, 2);
  const row = result.sessions["codex:task"];
  assert.equal(row.deviceName, "Work");
  assert.equal(row.totalTokens, 300);
  assert.equal(row.models.mx, 300);
  assert.equal(row.modelCosts.mx, 1);
  assert.equal(row.modelTokenComponents.mx.inputTokens, 280);
  assert.equal(row.providers.openai, 300);
  assert.equal(row.messageCount, 8);
  assert.equal(row.timedDurationMs, 200);
  assert.equal(row.contextTokens, 1001);
  assert.equal(row.contextWindow, 5000);
  assert.equal(row.turnEnded, false);
  assert.equal(row.startedAt, start + "T06:00:00Z");
  assert.equal(row.lastUsedAt, end + "T08:00:00Z");
  assert.equal(result.projects.demo.tokens, 300);
  assert.equal(result.projects.demo.clients.codex, 300);
});

test("reject revision or observation drift, missing dates, missing, duplicate, swapped or oversized pages", async () => {
  for (const corrupt of [
    (s) => {
      s.index.revision = "stale";
    },
    (s) => {
      s.index.observedAt = start + "T12:00:00Z";
    },
    (s) => {
      delete s.index.ranges[end];
    },
    (s) => {
      s.index.ranges[end].firstPage = 1;
    },
    (s) => {
      s.pages.pop();
    },
    (s) => {
      s.pages[0].push(s.pages[0][0]);
    },
    (s) => {
      s.pages[3] = s.pages[1];
    },
    (s) => {
      s.index.ranges[end].pageCount = 1000000;
    },
  ]) {
    const item = sample();
    corrupt(item);
    assert.equal(await load(stats, start, end, hub({ [id]: item })), null);
  }
});

test("legacy slices require exact dates and accept published zero-detail ranges", async () => {
  const legacy = {
    index: {
      revision,
      ranges: {
        yesterday: {
          start,
          end: start,
          totals: { totalTokens: 0 },
          firstPage: 0,
          pageCount: 0,
          sessions: 0,
          projects: 0,
        },
      },
    },
    pages: [],
  };
  const get = hub({ [id]: legacy });
  assert.equal(await load(stats, start, end, get), null);
  const result = await load(stats, start, start, get);
  assert.equal(result.partial, false);
  assert.deepEqual(Object.keys(result.sessions), []);
});

test("device filter, complete contributors and partial results retain correct accounting scope", async () => {
  const fleet = {
    devices: [device, { deviceId: "Mobile" }],
    fixedRangeRevisions: { [id]: revision, Mobile: revision },
  };
  const get = hub({ [id]: sample(), Mobile: sample() });
  const all = await load(fleet, start, end, get);
  assert.equal(all.sessions["codex:task"].totalTokens, 600);
  assert.equal(all.sessions["codex:task"].deviceName, "Work, Mobile");
  assert.equal((await load(fleet, start, end, get, "Mobile")).sessions["codex:task"].totalTokens, 300);
  const partial = await load(fleet, start, end, hub({ [id]: sample() }));
  assert.equal(partial.sessions["codex:task"].totalTokens, 300);
  assert.ok(partial.partial && partial.notes.length);
});

test("no network for invalid dates, unsupported intervals or absent revisions", async () => {
  let calls = 0;
  const get = async () => calls++;
  for (const [a, b] of [
    [end, start],
    ["2026-11-31", end],
    [start, "2026-12-31"],
  ]) {
    assert.equal(await load(stats, a, b, get), null);
  }
  assert.equal(await load({}, start, end, get), null);
  assert.equal(await allProjects(stats, get), null);
  assert.equal(calls, 0);
});

test("all-time pages require the exact digest, and replace rather than duplicate the device rollup", async () => {
  const rows = [
    ["demo", project(80)],
    ["other", { tokens: 20, label: "Other" }],
  ];
  const digest = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  const fleet = {
    devices: [
      { ...device, allTimeProjectsOmitted: true },
      { deviceId: "Other", periods: { allTime: { projects: { demo: project(7) } } } },
    ],
    periods: { allTime: { projects: { demo: project(7) } } },
    allTimeProjectRevisions: { [id]: digest },
  };
  const get = hub({ [id]: { index: { revision: digest, pageCount: 2 }, pages: [[rows[0]], [rows[1]]] } });
  const result = await allProjects(fleet, get);
  assert.equal(result.partial, false);
  assert.equal(result.projects.demo.tokens, 87);
  assert.equal(result.projects.demo.models.mx, 87);
  assert.equal((await allProjects(fleet, get, id)).projects.demo.tokens, 80);
  rows[0][1].tokens = 90;
  const partial = await allProjects(fleet, get);
  assert.equal(partial.projects.demo.tokens, 7);
  assert.ok(partial.partial && partial.notes.length);
  assert.equal(await allProjects(fleet, get, id), null);
});

// Optional compatibility check against an existing upstream checkout. This uses
// its real producer and Worker modules with in-memory storage and no network.
// TOKEN_MONITOR_ROOT=../upstream node --test test/ranges.test.cjs
if (process.env.TOKEN_MONITOR_ROOT) {
  test("upstream Worker round trip with a full 31-day publication and paged projects", async (t) => {
    const { resolve } = require("node:path");
    const { pathToFileURL } = require("node:url");
    const source = (path) => resolve(process.env.TOKEN_MONITOR_ROOT, path);
    const { HubDO } = await import(pathToFileURL(source("worker/src/index.js")));
    const { fixedRangeUploadPages } = require(source("src/shared/fixedRangeClient.js"));
    const { projectPageUpload, projectUploadPages } = require(source("src/shared/projectPageClient.js"));
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse(observedAt) });
    const data = new Map();
    const storage = {
      async get(k) {
        return structuredClone(data.get(k));
      },
      async put(k, v) {
        data.set(k, structuredClone(v));
      },
      async delete(k) {
        return data.delete(k);
      },
      async list({ prefix = "" }) {
        return structuredClone(new Map([...data].filter(([k]) => k.startsWith(prefix))));
      },
    };
    const worker = new HubDO({ storage }, { TOKEN_MONITOR_SECRET: "synthetic-test" });
    const call = async (path, method = "GET", body) => {
      const response = await worker.fetch(
        new Request("https://hub.invalid" + path, {
          method,
          headers: { authorization: "Bearer synthetic-test", "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      const json = await response.json();
      assert.equal(response.status, 200, path + " " + json.error);
      return json;
    };

    const record = {
      deviceId: "linux",
      updatedAt: observedAt,
      projectsEnabled: true,
      periodWindows: {
        timeZone: "UTC",
        today: { key: end, endsAt: "2026-12-02T00:00:00.000Z" },
        month: { key: "2026-12", endsAt: "2027-01-01T00:00:00.000Z" },
      },
    };
    const dailySessionPeriods = {};
    for (let i = 30; i >= 0; i--) {
      const date = new Date(Date.parse(end) - i * 86400000).toISOString().slice(0, 10);
      const n = 200 - i;
      dailySessionPeriods[date] = {
        totalTokens: n,
        models: { mx: n },
        clients: { codex: n },
        sessions: {
          "codex:task": {
            client: "codex",
            sessionId: "task",
            totalTokens: n,
            models: { mx: n },
            messageCount: 1,
            inputTokens: n - 20,
            outputTokens: 20,
            startedAt: date + "T05:04:00.000Z",
            lastUsedAt: date + "T09:00:00.000Z",
            providers: { openai: n },
            projectLabel: "Demo",
          },
        },
      };
    }
    const full = projectPageUpload({ allTime: { projects: { demo: project(5735) } } });
    await call("/api/ingest", "POST", {
      ...record,
      today: dailySessionPeriods[end],
      month: dailySessionPeriods[end],
      allTime: { totalTokens: 5735 },
      allTimeProjectsOmitted: true,
      allTimeProjectsRevision: full.revision,
    });
    for (const page of fixedRangeUploadPages({ ...record, dailySessionPeriods })) {
      await call("/api/fixed-ranges?deviceId=linux", "PUT", page);
    }
    for (const page of projectUploadPages(full))
      await call("/api/all-time-projects?deviceId=linux", "PUT", page);

    const live = await call("/api/stats");
    const got = await load(live, "2026-11-01", end, call);
    assert.equal(got.sessions["codex:task"].totalTokens, 5735);
    assert.equal(got.sessions["codex:task"].messageCount, 31);
    assert.equal(got.projects.demo.tokens, 5735);
    assert.equal(got.partial, false);
    const all = await allProjects(live, call);
    assert.equal(all.projects.demo.tokens, 5735);
    assert.equal(all.partial, false);
  });
}
