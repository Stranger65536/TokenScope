// Run with Node 22+ from TokenScope: node test/worker-fixture.mjs ../upstream [YYYY-MM-DD]
// Source checkout: Javis603/token-monitor@812c70a14b0c0d07ec11e9b0504be13950f0fe89.
// Only this optional regeneration step needs upstream. No remote requests occur.
// The Worker and collector modules run unmodified. Storage and time are local doubles.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const origin = process.argv[2] || "../upstream";
const load = (path) => import(pathToFileURL(resolve(origin, "worker/src", path)));
const { HubDO } = await load("index.js");
const { default: usage } = await load("shared/usage.js");
const { default: history } = await load("shared/history.js");
const day = process.argv[3] || "2026-12-18";
const month = day.slice(0, 7);
const atNoon = Date.parse(day + "T12:00:00.000Z");
const date = (offset) => new Date(atNoon + offset * 86400000).toISOString().slice(0, 10);
assert.equal(date(0), day);
const monthEnd = new Date(month + "-01T00:00:00.000Z");
monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
mock.timers.enable({ apis: ["Date"], now: atNoon });

const records = new Map();
const storage = {
  async get(key) {
    return structuredClone(records.get(key));
  },
  async put(key, value) {
    records.set(key, structuredClone(value));
  },
  async delete(key) {
    return records.delete(key);
  },
  async list({ prefix = "" } = {}) {
    return structuredClone(new Map([...records].filter(([key]) => key.startsWith(prefix))));
  },
};
const placeholder = "synthetic-in-memory-fixture";
const hub = new HubDO({ storage }, { TOKEN_MONITOR_SECRET: placeholder });
async function call(path, method = "GET", body) {
  const request = new Request("https://fake.invalid" + path, {
    method,
    headers: { authorization: "Bearer " + placeholder, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const response = await hub.fetch(request);
  const parsed = await response.json();
  assert.equal(response.status, 200, method + " " + path + " " + JSON.stringify(parsed.error));
  return parsed;
}

function device(deviceId, desktop) {
  const client = desktop ? "codex" : "claude";
  const updatedAt = day + "T11:59:45.000Z";
  const projectLabel = desktop ? "Atlas" : "Telemetry";
  const rows = [
    [-35, 2],
    [-6, 3],
    [-4, 1],
    [-3, 4],
    [-2, 2],
    [-1, 1],
    [0, 3],
  ].map(([offset, scale]) => {
    const weight = desktop ? scale : 5 - scale;
    const tokens = {
      input: (desktop ? 1000 : 1500) * weight,
      output: (desktop ? 600 : 500) * weight,
      reasoning: desktop ? 400 * weight : 0,
      cacheRead: (desktop ? 8000 : 5000) * weight,
      cacheWrite: desktop ? 0 : 1000 * weight,
    };
    const model = desktop ? (offset < -1 ? "gpt-5-mini" : "gpt-5") : "claude-sonnet-4-5";
    return {
      date: date(offset),
      client,
      model,
      projectLabel,
      provider: desktop ? "openai" : "anthropic",
      sessionId: deviceId + (offset >= -1 ? "-recent" : "-older"),
      sessionTitle: "Must not be synced by default",
      messages: 3 * weight,
      cost: weight * (desktop ? 0.018 : 0.022),
      ...tokens,
      performance: {
        timedTokens: Object.values(tokens).reduce((sum, x) => sum + x, 0),
        timedDurationMs: weight * 20000,
      },
      startedAt: date(offset) + "T11:14:00Z",
      lastUsedAt: date(offset) + "T11:59:00Z",
    };
  });
  const contributions = rows.map(
    ({ date, client, model, cost, messages, input, output, reasoning, cacheRead, cacheWrite }) => ({
      date,
      activeTimeMs: messages * 30000,
      clients: [
        { client, model, cost, messages, tokens: { input, output, reasoning, cacheRead, cacheWrite } },
      ],
    }),
  );
  const period = (prefix) =>
    usage.extractUsageFromTokscale(rows.filter((row) => row.date.startsWith(prefix)));
  const today = period(day);
  const monthData = period(month);
  const allTime = period("");
  allTime.projects = usage.projectRollupFromSessions(allTime.sessions);
  delete allTime.sessions;
  for (const p of [today, monthData]) {
    delete p.projects; // Inline periods omit this map so the hub rebuilds it from sessions.
    const current = p.sessions[client + ":" + deviceId + "-recent"];
    Object.assign(current, { contextTokens: 21500, contextWindow: 200000, turnEnded: true });
  }
  return {
    deviceId,
    hostname: deviceId + ".local",
    updatedAt,
    platform: desktop ? "win32-x64" : "linux-arm64",
    osName: desktop ? "Windows" : "Ubuntu",
    osVersion: desktop ? "11" : "24.04",
    agentVersion: "0.109.0",
    agentRuntime: desktop ? "widget" : "headless-agent",
    trackedClients: [client],
    projectsEnabled: true,
    historyAvailable: true,
    periodWindows: {
      timeZone: "UTC",
      today: { key: day, endsAt: date(1) + "T00:00:00.000Z" },
      month: { key: month, endsAt: monthEnd.toISOString() },
    },
    today,
    month: monthData,
    allTime,
    history: history.normalizeHistory(history.parseGraphResult({ contributions }), { todayKey: day }),
    limits: {
      updatedAt,
      refreshMs: 300000,
      providers: [
        {
          provider: client,
          accountKey: "sha256:" + (desktop ? "a" : "b").repeat(64),
          status: "ok",
          updatedAt,
          windows: [
            { kind: "session", usedPercent: 34, remainingPercent: 66, resetsAt: day + "T16:00:00Z" },
            { kind: "weekly", usedPercent: 75, remainingPercent: 25, resetsAt: date(3) + "T00:00:00Z" },
          ],
        },
      ],
    },
  };
}

try {
  await call("/api/ingest", "POST", device("workstation", true));
  await call("/api/ingest", "POST", device("build-box", false));
  await call("/api/v2/subscriptions", "PUT", {
    baseUpdatedAt: "",
    subscriptions: [
      {
        id: "demo-plan",
        provider: "codex",
        planName: "Plus",
        startDate: date(-35),
        amountMinor: 2000,
        currency: "USD",
        interval: "month",
        autoRenew: true,
        intervalCount: 1,
      },
    ],
  });

  const routes = {};
  for (const name of ["stats", "history", "devices", "subscriptions", "health"]) {
    const path = "/api/" + name;
    routes[path] = await call(path);
  }
  const { periods, limits } = routes["/api/stats"];
  const { daily, summary } = routes["/api/history"];
  assert.equal(routes["/api/health"].deviceCount, 2);
  assert.equal(routes["/api/devices"].devices.length, 2);
  assert.equal(routes["/api/subscriptions"].subscriptions[0].amountMinor, 2000);
  assert.equal(limits.providers.length, 2);
  assert.equal(periods.today.totalTokens, 46000);
  assert.equal(periods.today.cacheReadTokens, 34000);
  assert.equal(periods.today.cacheWriteTokens, 2000);
  assert.equal(periods.today.outputTokens, 4000);
  assert.equal(Object.keys(periods.today.sessions).length, 2);
  assert.equal(Object.keys(periods.today.projects).length, 2);
  assert.equal(Object.keys(periods.allTime.sessions).length, 0);
  assert.equal(daily.at(-1).tokens, periods.today.totalTokens);
  assert.equal(summary.totalTokens, periods.allTime.totalTokens);
  assert.equal(
    periods.month.totalTokens,
    daily.filter((d) => d.date.startsWith(month)).reduce((sum, d) => sum + d.tokens, 0),
  );
  const json = JSON.stringify(routes) + "\n";
  assert.ok(!json.includes("Must not be synced") && !json.includes(placeholder));
  assert.ok(Buffer.byteLength(json) < 100000);
  await writeFile(new URL("./worker-fixture.json", import.meta.url), json);
  console.log("Verified Worker fixture", day, Buffer.byteLength(json), "bytes");
} finally {
  mock.timers.reset();
}
