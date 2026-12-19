// Deterministic, fictional usage. Built with the same wire shape as online data.
(function (g) {
  "use strict";
  const { localDate, shift } = Metrics;
  const choices = [
    ["codex", "gpt-5.4", "Search index", "openai"],
    ["claude", "claude-sonnet-4-6", "Studio", "anthropic"],
    ["cursor", "gemini-3-pro", "Mobile client", "google"],
    ["claude", "claude-opus-4-6", "Search index", "anthropic"],
    ["opencode", "deepseek-v3.2", "Infra", "deepseek"],
  ];
  const titles = [
    "Compare query plans",
    "Refine color picker",
    "Add offline queue",
    "Review ranking tests",
    "Update build pipeline",
    "Measure cache hits",
    "Simplify export flow",
    "Fix list scrolling",
    "Check nested facets",
    "Profile the worker",
  ];
  const sum = (m, key, n) => (m[key] = (m[key] || 0) + n);
  function period(sessions, showSessions = true) {
    const p = {
      capabilities: { tokenComponents: true },
      totalTokens: 0,
      costUsd: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      clients: {},
      models: {},
      projects: {},
      sessions: {},
      clientModels: {},
      modelThroughput: {},
    };
    for (const s of sessions) {
      for (const key of [
        "totalTokens",
        "costUsd",
        "cacheReadTokens",
        "cacheWriteTokens",
        "outputTokens",
        "timedOutputTokens",
        "timedDurationMs",
      ])
        sum(p, key, s[key]);
      for (const [a, k] of [
        ["client", s.client],
        ["model", s.latestModel],
      ]) {
        for (const [suffix, key] of Object.entries({
          s: "totalTokens",
          Costs: "costUsd",
          CacheReads: "cacheReadTokens",
          CacheWrites: "cacheWriteTokens",
          Outputs: "outputTokens",
        })) {
          sum((p[a + suffix] ||= {}), k, s[key]);
        }
      }
      const timing = (p.modelThroughput[s.latestModel] ||= {});
      for (const key of ["timedOutputTokens", "timedDurationMs"]) sum(timing, key, s[key]);
      sum((p.clientModels[s.client] ||= {}), s.latestModel, s.totalTokens);
      const proj = (p.projects[s.projectLabel] ||= { label: s.projectLabel, clients: {}, models: {} });
      sum(proj, "tokens", s.totalTokens);
      sum(proj, "costUsd", s.costUsd);
      sum(proj.clients, s.client, s.totalTokens);
      sum(proj.models, s.latestModel, s.totalTokens);
      if (showSessions) p.sessions[s.client + ":" + s.sessionId] = s;
    }
    return p;
  }
  function day(date, items) {
    const p = period(items, false);
    const map = (axis) =>
      Object.fromEntries(
        Object.entries(p[axis + "s"]).map(([id, tokens]) => [
          id,
          {
            tokens,
            cost: p[axis + "Costs"][id],
            cacheReadTokens: p[axis + "CacheReads"][id],
            cacheWriteTokens: p[axis + "CacheWrites"][id],
            outputTokens: p[axis + "Outputs"][id],
            unclassifiedTokens: 0,
          },
        ]),
      );
    return {
      date,
      tokens: p.totalTokens,
      cost: p.costUsd,
      tokenComponentsAvailable: true,
      cacheReadTokens: p.cacheReadTokens,
      cacheWriteTokens: p.cacheWriteTokens,
      outputTokens: p.outputTokens,
      messages: items.reduce((s, v) => s + v.messageCount, 0),
      activeTimeMs: p.timedDurationMs,
      perClient: map("client"),
      perModel: map("model"),
    };
  }
  function sample(now = new Date()) {
    const today = localDate(now),
      month = today.slice(0, 7);
    const sessions = [];
    const pattern = [2330000, 3120000, 1620000, 3850000, 2710000, 3120000, 4560000];
    for (let i = 139; i >= 0; i--) {
      const date = shift(today, -i);
      const count = 6 + ((i * 3) % 5);
      const amount =
        i < 7
          ? pattern[6 - i]
          : Math.round(1950000 + 990000 * Math.cos(i * 1.7) + 475000 * Math.sin(i * 4.34));
      for (let j = 0; j < count; j++) {
        const idx = [0, 1, 0, 2, 1, 3, 0, 4, 0, 1][(j + i) % 10];
        const [client, model, projectLabel, provider] = choices[idx];
        const totalTokens = Math.floor(amount / count) + (j === 0 ? amount % count : 0);
        const cacheReadTokens = Math.floor(
          totalTokens * (0.49 + 0.18 * Math.sin(i * 7 + j * 4) + idx * 0.021),
        );
        const cacheWriteTokens = client === "claude" ? Math.floor(totalTokens * 0.097) : 0;
        const outputTokens = Math.floor(totalTokens * (0.074 + j * 0.008));
        const inputTokens = totalTokens - cacheReadTokens - cacheWriteTokens - outputTokens;
        const costUsd =
          ((inputTokens * 2.5 + outputTokens * 10 + cacheReadTokens * 0.25 + cacheWriteTokens * 3.1) *
            [1, 1.18, 0.62, 1.9, 0.12][idx]) /
          1e6;
        const ts = +now - i * 86400000 - (j * 29 + 2) * 60000;
        const lastUsedAt = new Date(ts).toISOString(),
          timedDurationMs = Math.round((outputTokens * 1000) / (37 + ((j * 13 + i) % 24)));
        sessions.push({
          sessionId: date + "-" + (j + 1),
          client,
          title: titles[idx + ((i + j) % 2) * 5],
          latestModel: model,
          projectLabel,
          totalTokens,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheWriteTokens,
          costUsd,
          reasoningTokens: Math.floor(outputTokens * 0.3),
          models: { [model]: totalTokens },
          modelCosts: { [model]: costUsd },
          providers: { [provider]: totalTokens },
          messageCount: 14 + (i % 7) + j * 2,
          contextTokens: i ? 0 : 92150,
          contextWindow: i ? 0 : 200000,
          turnEnded: !!(i + j),
          timedOutputTokens: outputTokens,
          timedDurationMs,
          startedAt: new Date(ts - timedDurationMs).toISOString(),
          lastUsedAt,
          deviceName: j % 3 ? "Studio" : "ThinkPad",
        });
      }
    }
    const at = (items, date) => items.filter((s) => s.sessionId.startsWith(date));
    function source(items) {
      const periods = {
        today: period(at(items, today)),
        month: period(at(items, month)),
        allTime: period(items, false),
      };
      const daily = Array.from({ length: 140 }, (_, i) => shift(today, i - 139)).map((d) =>
        day(d, at(items, d)),
      );
      const monthly = [...new Set(daily.map((d) => d.date.slice(0, 7)))].map((month) => ({
        ...day(month, at(items, month)),
        month,
      }));
      const history = {
        daily,
        monthly,
        dailyTotals: daily,
        summary: {
          activeDaysComplete: true,
          activeDays: 140,
          currentStreak: 140,
          longestStreak: 140,
          messages: daily.reduce((s, d) => s + d.messages, 0),
          activeTimeMs: periods.allTime.timedDurationMs,
        },
      };
      return { periods, history, historyAvailable: true };
    }
    const devices = ["Studio", "ThinkPad"].map((deviceId, i) => ({
      ...source(sessions.filter((s) => s.deviceName === deviceId)),
      deviceId,
      osName: i ? "Windows 11" : "macOS",
      agentVersion: "0.109.0",
      updatedAt: new Date(+now - (i + 1) * 35000).toISOString(),
      stale: false,
      periodWindows: {
        today: { key: today, endsAt: new Date(+now + 86400000).toISOString() },
        month: { endsAt: new Date(+now + 86400000).toISOString() },
      },
    }));
    const { periods, history } = source(sessions);
    const providers = ["codex", "claude"].map((provider, i) => ({
      provider,
      status: "ok",
      plan: i ? "Max" : "Pro",
      updatedAt: now.toISOString(),
      windows: [
        { kind: "session", usedPercent: i ? 21 : 63, resetsAt: new Date(+now + 3840000).toISOString() },
        { kind: "weekly", usedPercent: i ? 72 : 44, resetsAt: new Date(+now + 245000000).toISOString() },
      ],
    }));
    const subscriptions = providers.map((p) => ({
      provider: p.provider,
      planName: p.plan,
      autoRenew: true,
      kind: "subscription",
      amountMinor: p.plan === "Max" ? 10000 : 20000,
      currency: "USD",
      interval: "month",
      startDate: shift(today, -85),
    }));
    const stats = { periods, devices, limits: { providers }, updatedAt: now.toISOString() };
    return {
      stats,
      history,
      records: { devices },
      subscriptions,
      health: { runtime: "cloudflare-worker", deviceCount: 2 },
      details: (start, end, id) =>
        period(
          sessions.filter(
            (s) =>
              (!id || s.deviceName === id) &&
              s.sessionId.slice(0, 10) >= start &&
              s.sessionId.slice(0, 10) <= end,
          ),
        ),
    };
  }
  g.sample = sample;
})(globalThis);
