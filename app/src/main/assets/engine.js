// No UI, networking or side effects. Wire counters are normalized once before summing.
(function (g) {
  "use strict";
  const DAY = 86400000;
  const n = (x) => (Number.isFinite(+x) ? Math.max(0, +x) : 0);
  const dateMs = (date) => Date.parse(date + "T00:00:00Z");
  const valid = (date) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(dateMs(date)) &&
    new Date(dateMs(date)).toISOString().slice(0, 10) === date;
  const shift = (d, days) => new Date(dateMs(d) + days * DAY).toISOString().slice(0, 10);
  const localDate = (now) => new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const dayCount = (start, end) => 1 + Math.round((dateMs(end) - dateMs(start)) / DAY);
  const array = (v) => (Array.isArray(v) ? v : []);
  const name = (d) => d.displayName || d.deviceId || d.hostname || "Device";
  const dict = () => Object.create(null);
  function bounds(mode, today, custom) {
    const week = (new Date(dateMs(today)).getUTCDay() + 6) % 7;
    if (mode === "custom") return custom;
    if (mode === "allTime") return { start: null, end: today };
    if (mode === "yesterday") return { start: shift(today, -1), end: shift(today, -1) };
    const offsets = { today: 0, week, month: Number(today.slice(-2)) - 1, last7: 6, last30: 29, last90: 89 };
    return { start: shift(today, -offsets[mode]), end: today };
  }
  function fields(v = {}, exact = false) {
    const tokens = n(v.totalTokens ?? v.tokens),
      cost = n(v.costUsd ?? v.cost);
    const read = Math.min(tokens, n(v.cacheReadTokens));
    const write = Math.min(tokens - read, n(v.cacheWriteTokens));
    const out = Math.min(tokens - read - write, n(v.outputTokens));
    const rest = tokens - read - write - out;
    // A missing component is not evidence that all remaining tokens are prompts.
    const unknown =
      v.unclassifiedTokens != null
        ? Math.min(rest, n(v.unclassifiedTokens))
        : v.inputTokens != null
          ? Math.max(0, rest - n(v.inputTokens))
          : exact || v.tokenComponentsAvailable === true
            ? 0
            : rest;
    return {
      tokens,
      cost,
      read,
      write,
      out,
      input: rest - unknown,
      unknown,
      unpriced: Math.min(tokens, n(v.unpricedTokens)),
      timed: n(v.timedOutputTokens),
      duration: n(v.timedDurationMs),
      activity: n(v.activeTimeMs),
      messages: n(v.messages ?? v.messageCount),
    };
  }
  const keys = Object.keys(fields());
  const row = () => ({ ...fields(), models: dict(), tools: dict() });
  function add(to, from) {
    for (const k of keys) to[k] += n(from[k]);
    return to;
  }
  function combine(items) {
    const sum = row();
    for (const r of items) {
      if (!r) continue;
      add(sum, r);
      for (const axis of ["models", "tools"])
        for (const [k, v] of Object.entries(r[axis] || {})) {
          const dest = (sum[axis][k] ||= fields());
          add(dest, v);
        }
    }
    return sum;
  }
  function unattributed(total, map) {
    const assigned = Object.values(map).reduce((a, b) => add(a, b), fields());
    if (assigned.tokens < total.tokens) {
      let key = "Unattributed";
      while (map[key]) key += "*";
      map[key] = fields({ tokens: total.tokens - assigned.tokens, cost: total.cost - assigned.cost });
    }
  }
  function native(p) {
    if (!p) return null;
    const exact =
      p.capabilities?.tokenComponents === true ||
      (p.capabilities?.tokenComponents == null &&
        ["outputTokens", "cacheWriteTokens", "cacheReadTokens"].every((k) => p[k] != null));
    const result = { ...row(), ...fields(p, exact) };
    for (const [axis, dest] of [
      ["model", "models"],
      ["client", "tools"],
    ]) {
      const map = result[dest];
      const values = p[axis + "s"] || {};
      for (const id of new Set([...Object.keys(values), ...Object.keys(p[axis + "Costs"] || {})])) {
        const get = (suffix) => p[axis + suffix]?.[id];
        map[id] = fields(
          {
            tokens: values[id],
            cost: get("Costs"),
            cacheReadTokens: get("CacheReads"),
            cacheWriteTokens: get("CacheWrites"),
            outputTokens: get("Outputs"),
            unclassifiedTokens:
              p[axis + "UnclassifiedTokens"] != null ? (get("UnclassifiedTokens") ?? 0) : undefined,
            unpricedTokens: get("UnpricedTokens"),
            ...(axis === "model" ? p.modelThroughput?.[id] : {}),
          },
          exact,
        );
      }
      unattributed(result, map);
    }
    return result;
  }
  function historical(d) {
    const result = { ...row(), ...fields(d) };
    for (const [src, dest] of [
      ["perModel", "models"],
      ["perClient", "tools"],
    ]) {
      for (const [key, v] of Object.entries(d[src] || {})) {
        result[dest][key] = fields(
          typeof v === "number" ? { tokens: v } : v || {},
          d.tokenComponentsAvailable === true,
        );
      }
      unattributed(result, result[dest]);
    }
    return result;
  }
  function rate(v) {
    const denom = v.read + v.write + v.input;
    return denom > 0 ? (100 * v.read) / denom : null;
  }
  function speed(v) {
    return v.duration > 0 ? (v.timed * 1000) / v.duration : null;
  }
  function expired(d, key, now) {
    if (key === "allTime") return false;
    const end = Date.parse(d.periodWindows?.[key]?.endsAt);
    if (Number.isFinite(end)) return +now >= end;
    const updated = Date.parse(d.updatedAt || d.receivedAt);
    const len = key === "month" ? 7 : 10;
    return (
      Number.isFinite(updated) &&
      new Date(updated).toISOString().slice(0, len) !== now.toISOString().slice(0, len)
    );
  }
  function deviceDay(d, now) {
    const date = d.periodWindows?.today?.key;
    if (valid(date) && !expired(d, "today", now) && Math.abs(+now - dateMs(date)) < 2 * DAY) return date;
    if (d.periodWindows?.timeZone) {
      try {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: d.periodWindows.timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(now);
        return ["year", "month", "day"].map((k) => parts.find((v) => v.type === k).value).join("-");
      } catch (_) {}
    }
    return localDate(now);
  }
  function series(hist, today, live, summary, now) {
    const daily = new Map(),
      monthly = new Map();
    const complete = hist?.summary?.activeDaysComplete === true && Array.isArray(hist.dailyTotals);
    function keep(item) {
      if (valid(item.date)) daily.set(item.date, historical(item));
    }
    if (complete) array(hist.dailyTotals).forEach(keep);
    array(hist?.daily).forEach(keep);
    for (const m of array(hist?.monthly)) if (valid(m.month + "-01")) monthly.set(m.month, historical(m));
    function overlay(map, key, p) {
      if (!p) return;
      const prev = map.get(key),
        next = native(p);
      if (prev && prev.tokens > next.tokens) return;
      next.messages = prev?.messages || 0;
      for (const [id, t] of Object.entries(next.tools)) t.messages = prev?.tools?.[id]?.messages || 0;
      next.activity = prev?.activity || 0;
      map.set(key, next);
    }
    if (!summary || !expired(summary, "today", now)) overlay(daily, today, live?.today);
    if (!summary || !expired(summary, "month", now)) overlay(monthly, today.slice(0, 7), live?.month);
    return { daily, monthly, complete, history: hist, hasDays: array(hist?.daily).length > 0 || complete };
  }
  function mergeMaps(sources, key) {
    const dates = new Map();
    for (const s of sources)
      for (const [date, v] of s[key]) {
        if (!dates.has(date)) dates.set(date, []);
        dates.get(date).push(v);
      }
    return new Map([...dates].map(([date, vs]) => [date, combine(vs)]));
  }
  // Per-device histories let us replace, rather than add, each live day in its own time zone.
  function prepare(stats, history, records, now = new Date()) {
    const devices = array(stats.devices);
    const byId = new Map(array(records?.devices).map((d) => [d.deviceId, d]));
    const parts = devices.map((d) => {
      const rec = byId.get(d.deviceId);
      const today = deviceDay(d, now);
      const s = series(rec?.history, today, d.periods, d, now);
      const contributes = ["allTime", "today", "month"].some((k) => n(d.periods?.[k]?.totalTokens) > 0);
      return {
        ...s,
        stats: d,
        today,
        verified: !contributes || (rec?.historyAvailable === true && s.hasDays),
        contributes,
        now,
      };
    });
    const dates = parts.map((p) => p.today).sort();
    const today = dates.at(-1) || localDate(now);
    const agg = series(history, today, stats.periods, null, now);
    const verified = parts.length > 0 && parts.every((d) => d.verified) && parts.length === byId.size;
    if (verified) {
      agg.daily = mergeMaps(parts, "daily");
      agg.hasDays = parts.some((d) => d.hasDays);
      if (parts.every((p) => !p.contributes || p.history?.monthly?.length))
        agg.monthly = mergeMaps(parts, "monthly");
    } else if (new Set(dates).size > 1 && history) {
      // The aggregate live snapshot can include two different dates. Don't assign it to one.
      Object.assign(agg, series(history, today, null, null, now));
    }
    return { ...agg, stats, today, now, parts, verified, mixed: new Set(dates).size > 1 };
  }
  function span(src, start, end) {
    const count = dayCount(start, end);
    if (!valid(start) || !valid(end) || count < 1 || count > 370) return [];
    return Array.from({ length: count }, (_, i) => {
      const date = shift(start, i);
      return { date, ...(src.daily.get(date) || row()) };
    });
  }
  function report(data, mode, custom, deviceId = null) {
    const src = data.parts.find((p) => p.stats.deviceId === deviceId) || data;
    const { today, stats, history, now } = src;
    const { start, end } = bounds(mode, today, custom) || {};
    const notes = [];
    const isDirect = ["allTime", "month", "today"].includes(mode);
    const past = src !== data && isDirect && expired(stats, mode, now);
    const wire = isDirect
      ? past
        ? { totalTokens: 0, sessions: {}, projects: {} }
        : stats.periods?.[mode]
      : null;
    const within = (date) => src.complete || date >= shift(today, -369);
    const historyUsable = src.hasDays && (src === data || src.verified || !!src.history);
    const hasRange =
      historyUsable &&
      (mode === "allTime" ||
        (valid(start) && valid(end) && start <= end && dayCount(start, end) <= 370 && within(start)));
    let days =
      mode === "allTime"
        ? [...src.monthly].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, ...v }))
        : hasRange
          ? span(src, start, end)
          : [];
    if (mode === "allTime" && !history?.monthly?.length && !data.verified) days = [];
    if (mode === "allTime") {
      const buckets = new Map();
      for (const [date, d] of src.daily) {
        const key = date.slice(0, 7);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(d);
      }
      days = days.map((m) => {
        const detailed = combine(buckets.get(m.date) || []);
        return detailed.tokens === m.tokens && detailed.unknown < m.unknown
          ? { ...m, ...detailed, cost: m.cost }
          : m;
      });
    }
    const summed = combine(days);
    const total = wire ? native(wire) : hasRange ? summed : null;
    if (!isDirect && !total)
      notes.push("Daily history is unavailable for this range. Try Today, Month or All time.");
    if (!isDirect && total && !src.verified)
      notes.push("History coverage could not be verified for every device. These totals may be partial.");
    if (src.mixed)
      notes.push("Devices report different local dates. History groups activity by its recorded date.");
    if (past) notes.push("The last reported period has ended. This device has not synced a new one yet.");
    if (wire && days.length > 0 && summed.tokens !== total.tokens)
      notes.push("The chart uses synced history. The headline uses the hub’s period total, which differs.");
    if (!days.length && total && mode !== "today")
      notes.push("No detailed trend was synced for this period.");
    const summary = history?.summary;
    const active =
      mode === "allTime"
        ? summary?.activeDaysComplete === true
          ? n(summary.activeDays)
          : null
        : days.length
          ? days.filter((d) => d.tokens > 0).length
          : null;
    const activity = mode === "allTime" ? n(summary?.activeTimeMs) : summed.activity;
    const messages = mode === "allTime" ? n(summary?.messages) : summed.messages;
    let previous = null;
    if (start && hasRange && src.verified) {
      const first = shift(start, -dayCount(start, end));
      if (within(first) && (src.complete || [...src.daily.keys()].some((k) => k <= first)))
        previous = combine(span(src, first, shift(start, -1)));
    }
    const omitted = n(stats.sessionDetailsOmitted?.[mode]);
    const incomplete =
      !!stats.periodProjectsOmitted?.[mode] ||
      stats.projectsEnabled === false ||
      (mode === "allTime" &&
        (stats.projectsIncomplete || stats.allTimeProjectsOmitted || stats.allTimeProjectsIncomplete));
    return {
      src,
      mode,
      start,
      end,
      today,
      wire,
      days,
      total,
      notes,
      previous,
      active,
      activity,
      messages,
      omitted,
      incomplete,
    };
  }
  g.Metrics = {
    n,
    array,
    name,
    valid,
    shift,
    dayCount,
    localDate,
    bounds,
    fields,
    combine,
    native,
    historical,
    rate,
    speed,
    prepare,
    report,
  };
})(globalThis);
