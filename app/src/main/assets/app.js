(function () {
  "use strict";
  const {
    n,
    array,
    name,
    valid,
    shift,
    dayCount,
    localDate,
    fields,
    combine,
    native,
    rate,
    speed,
    prepare,
    report,
  } = Metrics;
  const {
    esc,
    icon,
    brand,
    colors,
    metrics,
    num,
    short,
    money,
    pct,
    duration,
    value,
    date,
    stamp,
    tool,
    btn,
    ib,
    kv,
    note,
    empty,
    tag,
    dot,
    meter,
    split,
    totals,
    plot,
  } = UI;
  const $ = (id) => document.getElementById(id);
  const tabs = [
    ["home", "Overview"],
    ["layers", "Breakdown"],
    ["chat", "Sessions"],
    ["cloud", "Hub"],
  ];
  const periods = {
    today: "Today",
    yesterday: "Yesterday",
    week: "This week",
    last7: "Last 7 days",
    last30: "Last 30 days",
    last90: "Last 90 days",
    month: "This month",
    allTime: "All time",
    custom: "Custom dates",
  };
  const axes = { models: "Models", tools: "Tools", projects: "Projects", devices: "Devices" };
  const live = !!window.Native;
  const calls = new Map();
  let callId = 0,
    generation = 0,
    toastTimer;
  let state = {
    url: "",
    demo: false,
    busy: false,
    page: 0,
    mode: "last7",
    device: null,
    metric: "tokens",
    axis: "models",
    chart: "line",
    point: -1,
    sessionSort: "recent",
    sort: "tokens",
    query: "",
    limit: 40,
    cache: new Map(),
    issues: [],
    error: "",
  };
  let data,
    raw,
    view,
    items = [],
    sessions = [],
    detail,
    activeGroups = [],
    modal = false;
  function bridge(action, payload = {}) {
    return new Promise((resolve, reject) => {
      const id = String(++callId);
      calls.set(id, { resolve, reject });
      try {
        window.Native.request(id, action, JSON.stringify(payload));
      } catch (err) {
        calls.delete(id);
        reject(err);
      }
    });
  }
  window.onNative = (id, ok, value) => {
    const call = calls.get(id);
    if (call) {
      calls.delete(id);
      if (ok) call.resolve(value);
      else call.reject(new Error(String(value)));
    }
  };
  const get = (path) => bridge("get", { path });
  const toast = (msg) => {
    $("toast").textContent = msg;
    $("toast").className = "visible";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($("toast").className = ""), 3100);
  };
  function dismiss() {
    if (!modal) return;
    modal = false;
    $("overlay").innerHTML = "";
    $("root").inert = false;
    document.body.classList.remove("locked");
  }
  function sheet(title, html) {
    modal = true;
    $("overlay").innerHTML =
      `<div class="shade" data-action="close"></div><section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet"><header><h2>${esc(title)}</h2>${ib("close", "close", "Close")}</header>${html}</section>`;
    $("root").inert = true;
    document.body.classList.add("locked");
    document.querySelector(".sheet header button").focus({ preventScroll: true });
  }
  function config() {
    if (!live)
      return sheet(
        "Offline demo",
        `<p>This preview uses fictional data. Open the Android app to connect your own Token Monitor Worker.</p>${btn("close", "Continue exploring", "primary")}`,
      );
    const error = state.error ? note(state.error) : "";
    sheet(
      state.url ? "Hub connection" : "Connect your hub",
      `
    <p>Use your Token Monitor Worker address and the shared secret configured on the hub.</p>
    <form id="connect" autocomplete="off">
    <label>Worker URL<input type="url" required maxlength="2048" id="url" inputmode="url" placeholder="https://your-hub.workers.dev" value="${esc(state.url)}" autocapitalize="off" spellcheck="false"></label>
    <label>Shared secret<div class="secret"><input id="secret" type="password" required maxlength="4096" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="TOKEN_MONITOR_SECRET">${ib("reveal", "eye", "Show or hide secret")}</div></label>
    <div class="secure">${icon("lock", 15)} Read-only over HTTPS · Encrypted on this device</div>
    <div id="connect-error" role="alert">${error}</div>
    <button type="submit" class="primary">${state.url ? "Reconnect" : "Connect"} ${icon("arrow")}</button>
    </form>${state.url ? btn("forget", "Disconnect and erase saved credentials", "danger") : ""}`,
    );
  }
  function welcome() {
    $("root").innerHTML = `<main class="welcome">${brand}
    <div class="intro"><div class="art">
    <svg viewBox="0 0 320 175" width="100%" aria-hidden="true">
    <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#60ebc6" stop-opacity=".32"/><stop offset="1" stop-color="#60ebc6" stop-opacity="0"/></linearGradient></defs>
    ${[35, 70, 105, 140].map((y) => `<path d="M0 ${y}H320" stroke="#304048" stroke-dasharray="3 5"/>`).join("")}
    <path d="M1 145C35 141 38 78 65 83S106 147 142 99S180 39 207 69S260 122 318 17V172H1Z" fill="url(#fade)"/>
    <path d="M1 145C35 141 38 78 65 83S106 147 142 99S180 39 207 69S260 122 318 17" fill="none" stroke="#65ebc9" stroke-width="3"/>
    <path d="M1 157Q30 125 60 133T120 126T181 116T236 125T318 75" fill="none" stroke="#9a92ff" stroke-width="2"/>
    </svg></div><h1>Your AI usage,<br>in one place.</h1><p>Explore tokens, costs and sessions across the devices linked to your Token Monitor hub.</p></div>
    <div>${state.error ? note(state.error) : ""}${
      state.busy
        ? `<p class="loading">${icon("sync")} Reading hub…</p>`
        : state.url
          ? btn("refresh", "Try again", "primary") + btn("config", "Connection settings", "secondary")
          : btn("config", "Connect your hub " + icon("arrow"), "primary") +
            btn("demo", "Explore demo", "secondary")
    }</div></main>`;
  }
  function resetList() {
    state.query = "";
    state.limit = 40;
    state.point = -1;
  }
  function installData(bundle, demo) {
    const next = prepare(bundle.stats, bundle.history, bundle.records);
    raw = bundle;
    data = next;
    state.cache.clear();
    state.demo = demo;
    state.error = "";
    state.point = -1;
    if (state.device && !data.parts.some((d) => d.stats.deviceId === state.device)) state.device = null;
    if (
      !data.hasDays &&
      state.mode === "last7" &&
      !Object.keys(bundle.stats.fixedRangeRevisions || {}).length
    )
      state.mode = "month";
    state.synced = new Date();
  }
  async function refresh(prefetched) {
    if (state.busy) return;
    if (state.demo && !prefetched) {
      installData(sample(), true);
      render();
      toast("Demo refreshed");
      return;
    }
    const epoch = ++generation;
    state.busy = true;
    if (!data) welcome();
    else document.querySelector(".refresh")?.classList.add("spinning");
    try {
      const stats = prefetched || (await get("/api/stats"));
      const issues = [];
      const optional = (path, label) =>
        get(path).catch((e) => {
          issues.push(label + " · " + e.message);
          return null;
        });
      const settings = {};
      const groups = ["modelAliases", "customPricing", "limitAccountPresentation"].filter(
        (k) => stats.syncSettingsRevisions?.[k] > 0,
      );
      const [h, records, subs, health] = await Promise.all([
        optional("/api/history", "History"),
        optional("/api/devices", "Devices"),
        optional("/api/subscriptions", "Subscriptions"),
        optional("/api/health", "Hub health"),
        ...groups.map(async (k) => {
          settings[k] = (await optional("/api/sync/settings/" + k, k))?.value;
        }),
      ]);
      if (epoch !== generation) return;
      const history = h?.history || h || stats.historyPreview;
      installData(
        { stats, history, records, settings, subscriptions: array(subs?.subscriptions), health },
        false,
      );
      state.issues = issues;
      if (!h && !data.verified) state.issues.push("Trends may be limited to preview dates.");
    } catch (e) {
      if (epoch === generation) state.error = e.message;
    } finally {
      if (epoch === generation) {
        state.busy = false;
        for (const [k, v] of state.cache) if (v.loading) state.cache.delete(k);
        render();
      }
    }
  }
  document.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (e.target.id === "connect") {
      const submit = e.target.querySelector("[type=submit]");
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = "Verifying connection…";
      const alert = $("connect-error");
      alert.innerHTML = "";
      document.querySelector(".sheet header button").disabled = true;
      state.connecting = true;
      try {
        const connected = await bridge("connect", { url: $("url").value.trim(), secret: $("secret").value });
        $("secret").value = "";
        dismiss();
        state.url = connected.url;
        generation++;
        state.busy = false;
        data = raw = null;
        state.error = "";
        state.page = 0;
        state.device = null;
        state.mode = "last7";
        resetList();
        state.demo = false;
        await refresh(connected.stats);
      } catch (err) {
        alert.innerHTML = note(err.message);
        submit.disabled = false;
        submit.textContent = "Try again";
      } finally {
        state.connecting = false;
        const b = document.querySelector(".sheet header button");
        if (b) b.disabled = false;
      }
    }
    if (e.target.id === "dates") {
      const start = $("from").value,
        end = $("to").value;
      if (!valid(start) || !valid(end) || start > end || end > view.today || dayCount(start, end) > 370) {
        $("date-error").textContent = "Choose up to 370 days ending on or before today.";
        return;
      }
      state.custom = { start, end };
      selectPeriod("custom");
    }
  });
  function calendar() {
    const { start, end, today } = view;
    sheet(
      "Date range",
      `<div class="choices">${Object.entries(periods)
        .filter(([k]) => k !== "custom")
        .map(([k, v]) => btn("period:" + k, v, state.mode === k ? "on" : ""))
        .join("")}</div>
    <form id="dates"><h3>Custom dates</h3><div class="pair">
    <label>From<input type="date" required id="from" max="${today}" value="${start || shift(today, -6)}"></label>
    <label>Through<input type="date" required id="to" max="${today}" value="${end}"></label></div>
    <p class="sub">Up to 370 days, including both dates. The hub may keep a shorter history for some devices.</p>
    <div id="date-error" class="error"></div><button class="primary" type="submit">Apply dates</button></form>`,
    );
  }
  function menu(title, options, key, action) {
    sheet(
      title,
      `<div class="options">${Object.entries(options)
        .map(([k, label]) =>
          btn(
            action + ":" + k,
            esc(label) + (String(key) === k ? icon("check") : ""),
            String(key) === k ? "selected" : "",
          ),
        )
        .join("")}</div>`,
    );
  }
  function selectPeriod(mode) {
    state.mode = mode;
    resetList();
    dismiss();
    render(true);
  }
  function selectTab(i) {
    state.page = i;
    resetList();
    dismiss();
    render(true);
  }
  function rangeLabel(r) {
    if (!r.start) return "All time";
    const fmt = { month: "short", day: "numeric", year: "numeric" };
    return (
      (r.start === r.end
        ? ""
        : date(r.start, r.start.slice(0, 4) === r.end.slice(0, 4) ? undefined : fmt) + " – ") +
      date(r.end, fmt)
    );
  }
  function frame() {
    const dev = state.device ? name(view.src.stats) : "All devices";
    return `<header class="top">${brand}<div class="spacer"></div>${btn("config", `<i></i>${state.demo ? "Demo" : state.error ? "Offline" : "Hub"}`, "status" + (state.error ? " offline" : ""), "Hub connection")}
    ${ib("refresh", "sync", "Refresh", "refresh" + (state.busy ? " spinning" : ""))}${ib("config", "settings", "Connection settings")}</header>
    ${state.error ? note("Showing the last snapshot. " + state.error) : ""}
    ${state.issues.length && state.page !== 3 ? btn("tab:3", icon("info", 16) + " Some data is unavailable. View hub status.", "warning") : ""}
    ${
      state.page === 3
        ? ""
        : `<div class="toolbar">
    <div class="segment">${Object.entries({
      today: "Today",
      last7: "7D",
      last30: "30D",
      month: "Month",
      allTime: "All",
    })
      .map(([k, v]) => btn("period:" + k, v, k === state.mode ? "on" : "", periods[k]))
      .join(
        "",
      )}</div>${ib("calendar", "calendar", "Choose dates", "cal" + (["custom", "week", "yesterday", "last90"].includes(state.mode) ? " on" : ""))}</div>
    <div class="context">${btn("calendar", esc(rangeLabel(view)) + icon("down", 13))}${btn("devices", icon("device", 15) + "<span>" + esc(dev) + "</span>" + icon("down", 13), "device")}</div>`
    }`;
  }
  function nav() {
    return `<nav>${tabs.map(([ic, label], i) => btn("tab:" + i, icon(ic, 22) + label, state.page === i ? "current" : "")).join("")}</nav>`;
  }
  function currentDetails() {
    const { wire, mode, start, end } = view;
    const stats = data.stats;
    const key = [mode, start, end, state.device].join("|");
    const inline = { sessions: wire?.sessions || {}, projects: wire?.projects || {}, notes: [] };
    const all = mode === "allTime";
    if (state.demo) return wire ? inline : { ...raw.details(start, end, state.device), notes: [] };
    if (state.cache.has(key)) return state.cache.get(key);
    const published = all ? stats.allTimeProjectRevisions : stats.fixedRangeRevisions;
    const request =
      published &&
      Object.keys(published).length &&
      (all
        ? state.page === 1 && state.axis === "projects"
        : (!wire || view.omitted || view.incomplete) && dayCount(start, end) <= 31);
    if (!request) return inline;
    const loading = { ...inline, loading: true };
    // A mobile client should not hold every past drill-down in memory.
    if (state.cache.size >= 4) state.cache.delete(state.cache.keys().next().value);
    state.cache.set(key, loading);
    const epoch = generation;
    const read = (path) => (epoch === generation ? get(path) : Promise.reject(new Error("Cancelled")));
    const promise = all
      ? RangeClient.allProjects(stats, read, state.device)
      : RangeClient.load(stats, start, end, read, state.device);
    promise
      .catch(() => null)
      .then((v) => {
        if (epoch !== generation || state.cache.get(key) !== loading) return;
        const fallback = !!wire && v?.partial;
        const entry = !v
          ? { ...inline, notes: ["No matching detail pages. Refresh or try Today or Month."] }
          : fallback
            ? { ...inline, notes: v.notes }
            : { ...inline, ...v, paged: true };
        state.cache.set(key, entry);
        if (detail === loading) {
          const editing = document.activeElement === $("filter");
          const pos = editing ? $("filter").selectionStart : null;
          render();
          if (editing && $("filter")) {
            $("filter").focus({ preventScroll: true });
            $("filter").setSelectionRange(pos, pos);
          }
        }
      });
    return loading;
  }
  function makeSessions() {
    const rows = Object.entries(detail.sessions || {}).filter(([, s]) => s && typeof s === "object");
    return rows.map(([key, s]) => {
      const device =
        s.deviceName ||
        data.parts
          .filter((d) => Object.hasOwn(d.stats.periods?.[state.mode]?.sessions || {}, key))
          .map((d) => name(d.stats))
          .join(", ");
      const title = s.title || s.projectLabel || s.sessionId || key;
      return {
        s,
        key,
        title,
        device,
        v: fields(s),
        terms: [
          key,
          s.sessionId,
          s.client,
          tool(s.client),
          s.title,
          s.projectLabel,
          s.latestModel,
          ...Object.keys(s.models || {}),
          device,
        ]
          .join(" ")
          .toLowerCase(),
      };
    });
  }
  function sorted(axis) {
    if (axis === "devices")
      return data.parts
        .map((d) => ({
          label: name(d.stats),
          device: d.stats,
          v: report(data, state.mode, state.custom, d.stats.deviceId).total,
        }))
        .filter((r) => r.v);
    if (axis === "projects")
      return Object.entries(detail.projects || {}).map(([key, p]) => ({
        label: p.label || key,
        v: fields(p),
        project: p,
      }));
    return Object.entries(view.total?.[axis] || {}).map(([key, v]) => ({
      key,
      label: axis === "tools" ? tool(key) : key,
      v,
    }));
  }
  function compare(key) {
    return (a, b) => b.v[key] - a.v[key] || b.v.tokens - a.v.tokens;
  }
  function groupRows(rows, axis, sort, count = rows.length) {
    const sum = rows.reduce((s, r) => s + r.v[sort], 0);
    return rows
      .slice(0, count)
      .map((r, i) => {
        const color = colors[i % colors.length],
          v = r.v,
          share = sum ? (v[sort] * 100) / sum : 0;
        const extra = sort === "tokens" ? money(v.cost) : short(v.tokens) + " tokens";
        return btn(
          "group:" + i,
          `<div class="groupname">${dot(color)}<strong>${esc(r.label)}</strong><b>${value(sort, v[sort])}</b></div>
      <div class="groupinfo">${meter(share, color)}<small>${pct(share)}</small><small>${extra}</small></div>`,
          "group",
        );
      })
      .join("");
  }
  function groupDetail(r, axis) {
    const { label, v, key, device, project } = r;
    let html = project
      ? kv("Tokens", num(v.tokens)) +
        kv("Estimated cost", money(v.cost, true)) +
        (v.unpriced ? kv("Unpriced tokens", num(v.unpriced)) : "")
      : totals(v);
    if (axis === "models" || axis === "tools") {
      const days = view.days.map((d) => ({ date: d.date, tokens: n(d[axis]?.[key]?.tokens) }));
      if (days.length > 1 && days.some((d) => d.tokens))
        html =
          `<p>${esc(rangeLabel(view))} · Tokens</p>${plot(days, "tokens", "bars", -1, "drawer", colors[1])}` +
          html;
      const links = Object.entries(view.wire?.clientModels || {});
      if (links.length) {
        const linked =
          axis === "tools"
            ? view.wire.clientModels[key]
            : Object.fromEntries(links.filter(([, m]) => n(m[key])).map(([k, m]) => [tool(k), m[key]]));
        html += mapList(axis === "tools" ? "Models" : "Tools", linked);
      }
      html += btn("find:" + encodeURIComponent(key), "Search sessions " + icon("arrow"), "secondary");
    }
    if (project)
      html +=
        mapList("Tools", project.clients, true) +
        mapList("Models", project.models) +
        btn("find:" + encodeURIComponent(label), "Search sessions", "secondary");
    if (device)
      html =
        deviceInfo(device) +
        html +
        btn("device:" + data.parts.findIndex((d) => d.stats === device), "View this device", "primary");
    if ((project || device) && view.src !== data && axis === "devices")
      html += note("The Devices list always compares the whole fleet.");
    sheet(label, html);
  }
  function mapList(title, map, tools = false) {
    const list = Object.entries(map || {}).sort((a, b) => n(b[1]) - n(a[1]));
    return list.length
      ? `<h3>${title}</h3>` + list.map(([key, v]) => kv(tools ? tool(key) : key, num(n(v)))).join("")
      : "";
  }
  function delta(key) {
    if (
      !view.previous ||
      !view.previous[key] ||
      (["input", "out", "read", "write"].includes(key) && (view.previous.unknown || view.total.unknown))
    )
      return "";
    const value = (view.total[key] / view.previous[key] - 1) * 100;
    return btn(
      "comparison",
      icon(value < 0 ? "fall" : "up", 14) + pct(Math.abs(value)),
      "delta " + (value < 0 ? "negative" : ""),
    );
  }
  function comparison() {
    const before = shift(view.start, -dayCount(view.start, view.end)),
      p = view.previous;
    sheet(
      "Previous period",
      `<p>${esc(rangeLabel({ start: before, end: shift(view.start, -1) }))}</p>` +
        totals(p) +
        note("Change compares equal calendar spans. Today may still be in progress."),
    );
  }
  function hero() {
    const v = view.total,
      k = state.metric,
      p = state.point,
      d = view.days[p],
      multiple = view.days.length > 1;
    const tone =
      { input: colors[1], write: colors[2], out: colors[3], cost: colors[2], unknown: "#9da9ba" }[k] ||
      colors[0];
    const category = ["read", "write", "input", "out"].includes(k);
    const missing = category && v.tokens > 0 && v.unknown === v.tokens;
    const noTrend = category && view.days.some((day) => day.unknown);
    const title = (v.unknown && !["tokens", "cost", "unknown"].includes(k) ? "Known " : "") + metrics[k];
    return `<div class="card hero">
    <div class="row">${btn("metric", title + icon("down", 15), "metric")}
    ${multiple && !noTrend ? btn("chart", icon(state.chart === "bars" ? "chart" : "bars", 19), "iconbtn compact", "Switch chart type") : ""}</div>
    <div class="headline">${btn(d ? "day" : "totals", missing ? "—" : value(k, (d || v)[k]), "big")}${d ? btn("resetpoint", esc(d.date) + icon("close", 14), "delta") : delta(k)}</div>
    ${missing || noTrend ? note(missing ? "The hub did not sync this category." : "Some dates lack a full split. Choose Total tokens or Cost to see the trend.") : multiple ? plot(view.days, k, state.chart, p, "primary", tone) : `<p class="mini">${value(k, v[k], true)} · ${esc(rangeLabel(view))}</p>`}
    ${d ? btn("day", "View " + esc(d.date) + " details " + icon("next", 14), "daylink") : ""}
    ${v.unpriced ? note(num(v.unpriced) + " tokens have no price. Cost excludes them.") : ""}
    </div>`;
  }
  function overview() {
    const v = view.total;
    if (!v) return noRange();
    activeGroups = sorted("models").sort(compare("tokens"));
    const hit = rate(v);
    const list = groupRows(activeGroups, "models", "tokens", 3);
    return `<div class="dashboard"><div>
    <div id="hero">${hero()}</div>
    <div class="pair kpis">
      ${btn("cost", `<span>${icon("cost", 17)} Est. cost</span><strong>${money(v.cost)}</strong>`, "card kpi cost")}
      ${btn("cache", `<span>${icon("cache", 17)} ${v.unknown ? "Known hit rate" : "Cache hit"}</span><strong>${pct(hit)}</strong>`, "card kpi hit")}
    </div>
    ${view.notes.map(note).join("")}
    <section class="card"><div class="row"><h2>Token mix</h2>${btn("totals", "Details " + icon("next", 15), "link")}</div>${split(v)}</section>
    </div><div>
    ${activeGroups.length ? `<section class="card"><div class="row"><h2>Top models</h2>${btn("models", "See all " + icon("next", 15), "link")}</div>${list}</section>` : ""}
    <section class="card"><div class="row"><h2>Activity</h2>${btn("tab:2", "Sessions " + icon("next", 15), "link")}</div>
    ${kv("Synced sessions", detail.loading ? "Loading…" : sessions.length ? num(sessions.length) + ((view.omitted && !detail.paged) || detail.partial ? "+" : "") : "—")}
    ${kv("Active days", num(view.active))}${kv("Active time", duration(view.activity))}${kv("Messages", view.messages ? num(view.messages) : "—")}
    ${v.duration ? kv("Timed output rate", num(speed(v), 1) + " tok/s") : ""}
    ${activityExtras()}${view.days.length ? btn("ledger", icon("list", 17) + " Usage by date", "secondary") : ""}</section>
    ${activityMap()}</div></div>`;
  }
  function activityMap() {
    // Monday-first columns. The calendar is anchored to the selected end date.
    const src = view.src;
    if (!src.hasDays || !src.verified) return "";
    const end = view.end;
    const weekday = (new Date(end + "T00:00:00Z").getUTCDay() + 6) % 7;
    const start = shift(end, -(11 * 7 + weekday));
    if (!src.complete && start < shift(src.today, -369)) return "";
    const dates = Array.from({ length: dayCount(start, end) }, (_, i) => shift(start, i));
    const tokens = dates.map((d) => src.daily.get(d)?.tokens || 0);
    const peak = Math.max(...tokens);
    if (!peak) return "";
    return `<section class="card calendar-card"><div class="row"><h2>12-week activity</h2><small>${date(start)} – ${date(end)}</small></div>
    <div class="heatwrap"><div class="days"><small>M</small><small>W</small><small>F</small><small>S</small></div>
    <div class="heat">${dates.map((d, i) => `<button type="button" style="background-color:${tokens[i] ? "rgba(107,231,197," + (0.16 + 0.84 * Math.sqrt(tokens[i] / peak)) + ")" : "#252d39"}" aria-label="${d} · ${num(tokens[i])} tokens" data-action="heat:${d}"></button>`).join("")}</div></div>
    <small>Tap a day for usage · Peak ${short(peak)} tokens</small></section>`;
  }
  function activityExtras() {
    let more = "";
    if (state.mode === "allTime") {
      const s = view.src.history?.summary;
      if (s?.currentStreak != null) more += kv("Current streak", num(s.currentStreak) + " days");
      if (s?.longestStreak != null) more += kv("Longest streak", num(s.longestStreak) + " days");
      if (s?.peakDayTokens) more += kv("Peak day", num(s.peakDayTokens) + " tokens");
    } else if (view.days.length) {
      const peak = view.days.reduce((a, b) => (a.tokens >= b.tokens ? a : b));
      if (peak.tokens) more += kv("Peak · " + date(peak.date), short(peak.tokens) + " tokens");
    }
    return more;
  }
  function noRange() {
    return `<div class="card">${empty("calendar", "No daily totals", view.notes[0] || "No data was synced for these dates.")}${btn("period:month", "View this month", "secondary")}</div>`;
  }
  function render(top = false) {
    if (!data) {
      welcome();
      return;
    }
    view = report(data, state.mode, state.custom, state.device);
    detail = currentDetails();
    if (detail.periods?.length && !detail.partial && !view.wire) {
      const precise = combine(detail.periods.map(native));
      if (!view.total || view.total.tokens === precise.tokens) {
        if (!view.total)
          view.notes = ["Totals come from the hub’s published range. Daily history is unavailable."];
        if (!view.total || precise.unknown <= view.total.unknown) view.total = precise;
      } else
        view.notes.push(
          "Session pages and history have different totals. Refresh to check for a newer upload.",
        );
    }
    sessions = makeSessions();
    const content = [overview, breakdown, sessionsPage, hub][state.page]();
    $("root").innerHTML = `<main>${frame()}${content}</main>${nav()}`;
    if (top) window.scrollTo(0, 0);
  }

  function search(placeholder, sortLabel, act) {
    return `<div class="tools"><label class="search">${icon("search", 17)}<input type="search" id="filter" aria-label="${esc(placeholder)}" value="${esc(state.query)}" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="off"></label>${btn(act, icon("sort", 16) + esc(sortLabel), "order")}</div>`;
  }
  const breakdownSort = {
    tokens: "Tokens",
    cost: "Cost",
    read: "Cache read",
    input: "Input",
    write: "Cache write",
    out: "Output",
  };
  function breakdown() {
    const k = state.axis;
    return `<div class="row title"><h1>Breakdown</h1></div><div class="subtabs">${Object.entries(axes)
      .map(([key, label]) => btn("axis:" + key, label, key === k ? "selected" : ""))
      .join("")}</div>
    ${search("Find " + k, breakdownSort[state.sort], "sort")}<div id="results">${groups()}</div>`;
  }
  function groups() {
    const k = state.axis,
      sort = state.sort;
    activeGroups = sorted(k)
      .sort(compare(sort))
      .filter((r) => String(r.label).toLowerCase().includes(state.query.toLowerCase().trim()));
    const rows = activeGroups;
    const sum = rows.reduce((s, r) => s + r.v[sort], 0);
    let messages = k === "projects" ? detail.notes.map(note).join("") : "";
    if (!["tokens", "cost"].includes(sort) && rows.some((r) => r.v.unknown))
      messages += note("Only known component counts are ranked. Some usage is unclassified.");
    if (k === "projects" && view.incomplete && !detail.paged)
      messages += note("Project tracking was disabled or part of this rollup was omitted.");
    if (k === "devices" && state.device)
      messages += note("This comparison includes every device. Tap a device to filter the dashboard.");
    if (k === "devices" && rows.length < data.parts.length && !state.query)
      messages += note("Devices without history for this range were left out.");
    if (k === "projects" && detail.loading) messages += note("Reading project pages…");
    if (!rows.length) {
      const msg = state.query
        ? "Try a shorter search."
        : k === "projects"
          ? "Try Today or Month, or check that project sync is enabled."
          : "Choose a different date range or device.";
      return messages + empty(k === "projects" ? "folder" : "layers", "No " + k + " found", msg);
    }
    const segments = rows.slice(0, 5).map((r) => r.v[sort]);
    if (rows.length > 5) segments.push(Math.max(0, sum - segments.reduce((a, b) => a + b, 0)));
    const circle = segments
      .map((v, i) => {
        const width = (v / (sum || 1)) * 100;
        const offset = (segments.slice(0, i).reduce((a, b) => a + b, 0) / (sum || 1)) * 100;
        return width
          ? `<circle cx="65" cy="65" r="53" fill="none" stroke="${colors[i]}" stroke-width="14" pathLength="100" stroke-dasharray="${Math.max(width - 0.65, width * 0.85)} 100" stroke-dashoffset="-${offset}" transform="rotate(-90 65 65)"/>`
          : "";
      })
      .join("");
    const top = rows[0];
    return (
      messages +
      `<section class="card">
    <div class="ringrow"><div class="ring"><svg viewBox="0 0 130 130"><circle cx="65" cy="65" r="53" fill="none" stroke="#262e3a" stroke-width="14"/>${circle}</svg><div><b>${num(rows.length)}</b><small>${axes[k]}</small></div></div>
    <div class="leader"><small>${breakdownSort[sort]} · ${value(sort, sum)}</small><h2>${esc(top.label)}</h2><strong>${sum ? pct((top.v[sort] * 100) / sum) : "—"}</strong> of listed usage</div></div>
    ${groupRows(rows, k, sort, state.limit)}${more(rows.length)}</section>${view.notes.map(note).join("")}`
    );
  }
  function more(length) {
    return length > state.limit
      ? btn("more", "Show more · " + num(length - state.limit) + " left", "secondary")
      : "";
  }
  const sessionSort = {
    recent: "Recent",
    tokens: "Tokens",
    cost: "Cost",
    messages: "Messages",
    out: "Output",
  };
  function sessionsPage() {
    const total = sessions.reduce((s, row) => s + row.v.tokens, 0);
    const gaps =
      detail.partial || (!detail.paged && view.omitted > 0) || (view.total && total !== view.total.tokens);
    const coverage = detail.loading
      ? note("Loading recent sessions…")
      : view.omitted && !detail.paged
        ? note(
            num(view.omitted) +
              " session rows were omitted by the hub. Overall totals still include their usage.",
          )
        : gaps && sessions.length
          ? note(
              "Session rows cover " +
                num(total) +
                " tokens. Period totals include all contributions reported by the hub.",
            )
          : "";
    return `<div class="row title"><h1>Sessions</h1>${tag(num(sessions.length) + " synced")}</div>
    ${search("Title, project, model or ID", sessionSort[state.sessionSort], "sessionSort")}
    ${coverage}${detail.notes.map(note).join("")}${view.notes.map(note).join("")}
    <div id="results">${sessionRows()}</div>`;
  }
  function sessionRows() {
    items = sessions
      .filter((r) => r.terms.includes(state.query.trim().toLowerCase()))
      .sort(
        state.sessionSort === "recent"
          ? (a, b) => (Date.parse(b.s.lastUsedAt) || 0) - (Date.parse(a.s.lastUsedAt) || 0)
          : compare(state.sessionSort),
      );
    if (!items.length) {
      if (state.query)
        return empty("search", "No matching sessions", "Check the date range or try a different search.");
      if (detail.loading) return "";
      const why =
        state.mode === "allTime"
          ? "The hub doesn’t keep an all-time session list. Select a recent period to view synced sessions."
          : !view.wire
            ? "This hub has no session pages for these dates. Today and Month can include inline session details."
            : "No session rows were reported for this period.";
      return `<section class="card">${empty("chat", "No synced sessions", why)}${btn(state.mode === "month" ? "period:today" : "period:month", state.mode === "month" ? "View today" : "View this month", "secondary")}</section>`;
    }
    return `<div class="sessionlist">${items
      .slice(0, state.limit)
      .map(({ s, v, title, device }, i) => {
        const model = s.latestModel || Object.keys(s.models || {})[0];
        const subtitle = [tool(s.client), model, device].filter(Boolean).join(" · ");
        return btn(
          "session:" + i,
          `<div class="row"><strong>${esc(title)}</strong><b>${short(v.tokens)}</b></div>
    <p>${esc(subtitle)}</p>
    <div class="row"><small>${s.turnEnded === false ? dot(colors[0]) : ""}${stamp(s.lastUsedAt)} · ${num(s.messageCount)} msgs</small><small>${money(v.cost)}</small></div>`,
          "card session",
        );
      })
      .join("")}</div>${more(items.length)}`;
  }
  function showSession({ s, title, device, v }) {
    const info = [
      ["Tool", tool(s.client)],
      ["Project", s.projectLabel],
      ["Device", device],
      ["Kind", s.sessionKind],
      ["Started", stamp(s.startedAt)],
      ["Last activity", stamp(s.lastUsedAt)],
      ["Messages", num(s.messageCount)],
      ["Latest model", s.latestModel],
      ["Reasoning effort", s.reasoningEffort],
      ["Turn", s.turnEnded == null ? null : s.turnEnded ? "Finished" : "In progress"],
      ["Coverage", s.usageCoverage],
    ];
    const context = s.contextWindow
      ? kv("Context", num(s.contextTokens) + " / " + num(s.contextWindow)) +
        meter((100 * n(s.contextTokens)) / s.contextWindow, colors[1])
      : "";
    const models = Object.entries(s.models || {})
      .map(([model, tokens]) => {
        const evidence = s.modelTokenComponents?.[model];
        const row = kv(
          model,
          num(n(tokens)) + (s.modelCosts?.[model] != null ? " · " + money(s.modelCosts[model], true) : ""),
        );
        return evidence
          ? `<details><summary>${esc(model)} · ${num(n(tokens))}</summary>${kv("Observed", num(evidence.totalTokens))}${s.modelCosts?.[model] != null ? kv("Estimated cost", money(s.modelCosts[model], true)) : ""}${split(fields(evidence), true)}</details>`
          : row;
      })
      .join("");
    sheet(
      title,
      info
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => kv(k, v))
        .join("") +
        context +
        "<h3>Usage</h3>" +
        totals(v) +
        (s.reasoningTokens ? kv("Reasoning (informational)", num(s.reasoningTokens)) : "") +
        (models ? "<h3>Models</h3>" + models : "") +
        mapList("Providers", s.providers) +
        kv("Session ID", s.sessionId) +
        (s.parentSessionId ? kv("Parent session", s.parentSessionId) : ""),
    );
  }
  function deviceInfo(d) {
    let html =
      kv("Device", name(d)) +
      kv("Last report", stamp(d.updatedAt)) +
      kv("Status", d.stale ? "Stale" : d.stale === false ? "Fresh" : "Unknown");
    const extras = [
      ["System", [d.osName, d.osVersion].filter(Boolean).join(" ") || d.platform],
      ["Runtime", d.agentRuntime],
      ["Agent version", d.agentVersion],
      ["Time zone", d.periodWindows?.timeZone],
      ["Received", d.receivedAt ? stamp(d.receivedAt) : null],
      ["Upload interval", d.syncUploadIntervalMs ? duration(d.syncUploadIntervalMs) : null],
      ["Tracked tools", array(d.trackedClients).map(tool).join(", ")],
    ];
    html += extras
      .filter(([, v]) => v)
      .map(([k, v]) => kv(k, v))
      .join("");
    for (const [k, r] of Object.entries(d.clientHealth?.clients || {})) {
      html += `<details><summary>${esc(tool(k))} · ${esc(r.overall)}</summary>
      ${kv("Source", r.source?.state)}${kv("Collection", r.collection?.state)}
      ${r.collection?.syncDetailCode ? kv("Diagnostic", r.collection.syncDetailCode) : ""}
      ${r.data?.lastActivityDay ? kv("Last activity", r.data.lastActivityDay) : ""}
      ${r.data?.liveTokens != null ? kv("Live tokens", num(n(r.data.liveTokens))) : ""}</details>`;
    }
    return html;
  }
  function limitCard(provider) {
    const p = provider;
    const title = p.displayName || p.provider || "Provider";
    const custom = raw.settings?.limitAccountPresentation?.[p.provider]?.labels?.[p.accountKey];
    const label = [
      custom || p.accountLabel || p.profileName || p.accountName || p.accountEmail,
      p.planLabel || p.plan,
      p.sourceDeviceId,
    ]
      .filter(Boolean)
      .join(" · ");
    const windows = array(p.windows);
    const body = windows
      .map((w) => {
        const used =
          w.usedPercent != null
            ? n(w.usedPercent)
            : w.remainingPercent != null
              ? Math.max(0, 100 - w.remainingPercent)
              : w.limit > 0 && w.used != null
                ? (n(w.used) * 100) / w.limit
                : null;
        const amount = (v) => num(v, 3) + (w.currency ? " " + w.currency : "");
        const absolute =
          w.remaining != null
            ? amount(w.remaining) + " left"
            : w.used != null
              ? amount(w.used) + (w.limit != null ? " / " + amount(w.limit) : " used")
              : "";
        const reset = w.resetsAt
          ? (w.boundaryKind === "expiry"
              ? "Expires "
              : w.boundaryKind === "mixed"
                ? "Resets or expires "
                : "Resets ") + stamp(w.resetsAt)
          : "";
        return `<div class="window">${kv(w.label || w.kind || "Usage", used == null ? absolute || "—" : pct(used) + " used")}
    ${used != null && w.showMeter !== false ? meter(used, used >= 85 ? colors[2] : colors[0]) : ""}
    <small>${esc([used != null ? absolute : "", reset, w.detail].filter(Boolean).join(" · "))}</small></div>`;
      })
      .join("");
    return `<section class="card"><div class="row"><h2>${esc(tool(title))}</h2>${tag(esc(p.stale ? "Stale" : p.status || "Reported"))}</div>
    ${label ? `<p>${esc(label)}</p>` : ""}${body}
    ${p.balance?.amount != null ? kv("Balance", num(p.balance.amount, 3) + " " + (p.balance.currency || "")) : ""}
    ${p.updatedAt ? `<small>Updated ${stamp(p.updatedAt)}</small>` : ""}</section>`;
  }
  function subscription(s) {
    const amount = (v) => (v == null ? "—" : num(n(v) / 100, 2) + " " + (s.currency || ""));
    const label = [s.customName || s.provider, s.planName].filter(Boolean).join(" · ");
    const billing = s.interval
      ? s.intervalCount > 1
        ? " every " + s.intervalCount + " " + s.interval + "s"
        : " / " + s.interval
      : "";
    const dates = [
      ["Starts", s.startDate],
      ["Renews", s.nextRenewalOverride],
      ["Ends", s.endDate],
      ["Account", s.customAccountName],
    ];
    const history = array(s.periods);
    return `<div class="subscription"><strong>${esc(label)}</strong>${s.kind === "topup" ? kv("Total top-ups", amount(array(s.topUps).reduce((v, t) => v + n(t.amountMinor), 0))) : kv("Plan", amount(s.amountMinor) + billing)}
    ${s.autoRenew != null ? kv("Auto-renew", s.autoRenew ? "On" : "Off") : ""}
    ${dates
      .filter(([, v]) => v)
      .map(([k, v]) => kv(k, v))
      .join("")}
    ${array(s.topUps)
      .map((t) => kv("Top-up · " + t.date, amount(t.amountMinor)))
      .join("")}
    ${history.length ? `<details><summary>Plan history</summary>${history.map((h) => kv(h.startDate || h.planName || "Plan", num(n(h.amountMinor) / 100, 2) + " " + (h.currency || s.currency || ""))).join("")}</details>` : ""}</div>`;
  }
  function sharedSettings() {
    const aliases = raw.settings?.modelAliases,
      pricing = array(raw.settings?.customPricing);
    if (!aliases && !pricing.length) return "";
    const mappings = Object.entries(aliases?.modelAliases || {});
    return `<h2 class="outside">Shared model settings</h2><section class="card">
    <p class="sub">Charts use the original model IDs and costs reported by the hub.</p>
    ${
      aliases
        ? `<details><summary>Aliases · ${num(mappings.length)}</summary>
    ${kv("Grouping", aliases.modelAliasGrouping)}${mappings.map(([a, b]) => kv(a, b)).join("")}</details>`
        : ""
    }
    ${
      pricing.length
        ? `<details><summary>Custom prices · ${num(pricing.length)}</summary>
    <small>USD per million tokens</small>${pricing
      .map(
        (p) =>
          `<h3>${esc(p.modelId)}</h3>` +
          [
            ["inputPerM", "Input"],
            ["outputPerM", "Output"],
            ["cacheReadPerM", "Cache read"],
            ["cacheWritePerM", "Cache write"],
            ["cacheWrite1hPerM", "1h write"],
          ]
            .filter(([k]) => p[k] != null)
            .map(([k, label]) => kv(label, money(p[k], true)))
            .join(""),
      )
      .join("")}</details>`
        : ""
    }</section>`;
  }
  function hub() {
    const { health, stats, subscriptions } = raw;
    const providers = array(stats.limits?.providers);
    return `<div class="row title"><h1>Hub</h1>${btn("config", state.demo ? "Connect hub" : "Settings", "link")}</div>
    <section class="card"><div class="row"><h2>${esc(state.demo ? "Demo workspace" : state.url)}</h2>${icon("cloud", 24)}</div>
    ${kv("Last refresh", stamp(state.synced.toISOString()))}${kv("Backend", health?.runtime || "Token Monitor")}
    ${health?.hubBuild?.coreRevision ? kv("Core revision", health.hubBuild.coreRevision) : ""}
    ${kv("Devices", num(data.parts.length))}${state.issues.map(note).join("")}
    ${btn("refresh", icon("sync", 17) + " Refresh now", "secondary")}</section>
    <h2 class="outside">Current limits</h2>${providers.length ? providers.map(limitCard).join("") : note("No account limits have been reported.")}
    <h2 class="outside">Devices</h2><section class="card">${
      data.parts.length
        ? data.parts
            .map(({ stats: d }, i) =>
              btn(
                "machine:" + i,
                `${icon("device", 19)}<span>${esc(name(d))}<small>${stamp(d.updatedAt)}</small></span>${tag(d.stale ? "Stale" : d.stale === false ? "Fresh" : "Unknown")}${icon("next", 16)}`,
                "machine",
              ),
            )
            .join("")
        : note("No devices have synced yet.")
    }</section>
    <h2 class="outside">Subscriptions</h2><section class="card">${subscriptions.length ? subscriptions.map(subscription).join("") : note("No shared subscription records available.")}</section>
    ${sharedSettings()}<p class="footer">TokenScope 1.0 · Unofficial read-only client</p>`;
  }
  function dayDetail(i) {
    const d = view.days[i];
    if (!d) return;
    const list = (axis) =>
      Object.entries(d[axis])
        .sort((a, b) => b[1].tokens - a[1].tokens)
        .map(([k, v]) => kv(axis === "tools" ? tool(k) : k, num(v.tokens) + " · " + money(v.cost)))
        .join("");
    sheet(
      d.date,
      totals(d) +
        (d.activity ? kv("Active time", duration(d.activity)) : "") +
        (d.messages ? kv("Messages", num(d.messages)) : "") +
        (d.tokens ? "<h3>Models</h3>" + list("models") + "<h3>Tools</h3>" + list("tools") : "") +
        (d.date.length === 10 ? btn("inspect:" + i, "Explore this day", "primary") : ""),
    );
  }
  function ledger() {
    const days = view.days;
    sheet(
      "Usage by date",
      days.length
        ? days
            .map((d, i) =>
              btn(
                "day:" + i,
                `<span>${esc(d.date)}</span><b>${short(d.tokens)}</b><span>${money(d.cost)}</span>${icon("next", 15)}`,
                "ledger",
              ),
            )
            .reverse()
            .join("")
        : note("No history was synced for this period."),
    );
  }
  function filter() {
    if ($("results")) $("results").innerHTML = state.page === 1 ? groups() : sessionRows();
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "filter") {
      state.query = e.target.value;
      state.limit = 40;
      filter();
    }
  });
  function selectPoint(index) {
    state.point = index;
    if ($("hero")) $("hero").innerHTML = hero();
  }
  let drag = null;
  function probe(e) {
    const pos = Math.max(0, Math.min(1, (e.clientX - drag.left) / drag.width));
    const last = view.days.length - 1;
    const index =
      state.chart === "bars" ? Math.min(last, Math.floor((last + 1) * pos)) : Math.round(last * pos);
    if (index !== state.point) selectPoint(index);
  }
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest("#graph");
    if (!el) return;
    drag = el.getBoundingClientRect();
    probe(e);
  });
  document.addEventListener("pointermove", (e) => {
    if (drag) probe(e);
  });
  for (const event of ["pointerup", "pointercancel"]) document.addEventListener(event, () => (drag = null));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.appBack();
    if (e.target.id === "graph" && ["ArrowRight", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      selectPoint(
        Math.max(
          0,
          Math.min(
            view.days.length - 1,
            (state.point < 0 ? view.days.length - 1 : state.point) + (e.key === "ArrowRight" ? 1 : -1),
          ),
        ),
      );
      $("graph").focus({ preventScroll: true });
    }
  });
  document.addEventListener("click", async (e) => {
    const target = e.target.closest("[data-action]");
    if (!target || state.connecting) return;
    const [act, key] = target.dataset.action.split(":");
    const i = Number(key);
    switch (act) {
      case "close":
        dismiss();
        break;
      case "config":
        config();
        break;
      case "reveal":
        $("secret").type = $("secret").type === "password" ? "text" : "password";
        break;
      case "forget":
        sheet(
          "Disconnect hub?",
          `<p>This erases the encrypted connection on this phone. Your hub and its usage history stay untouched.</p>${btn("remove", "Disconnect", "primary")}${btn("close", "Cancel", "secondary")}`,
        );
        break;
      case "remove":
        generation++;
        try {
          await bridge("disconnect");
          dismiss();
          data = raw = view = detail = null;
          activeGroups = [];
          sessions = [];
          items = [];
          state.cache.clear();
          Object.assign(state, {
            busy: false,
            error: "",
            issues: [],
            demo: false,
            url: "",
            page: 0,
            mode: "last7",
            device: null,
          });
          resetList();
          welcome();
        } catch (err) {
          toast(err.message);
        }
        break;
      case "demo":
        installData(sample(), true);
        state.issues = [];
        render(true);
        break;
      case "refresh":
        await refresh();
        if (!state.error) toast(state.demo ? "Demo refreshed" : "Updated just now");
        break;
      case "tab":
        selectTab(i);
        break;
      case "period":
        selectPeriod(key);
        break;
      case "calendar":
        calendar();
        break;
      case "devices":
        menu(
          "Devices",
          Object.fromEntries([["-1", "All devices"], ...data.parts.map((d, i) => [i, name(d.stats)])]),
          data.parts.findIndex((d) => d.stats.deviceId === state.device),
          "device",
        );
        break;
      case "machine":
        sheet(
          name(data.parts[i].stats),
          deviceInfo(data.parts[i].stats) + btn("device:" + i, "View usage", "primary"),
        );
        break;
      case "device":
        state.device = data.parts[i]?.stats.deviceId || null;
        selectTab(state.page === 3 || (state.axis === "devices" && state.page === 1) ? 0 : state.page);
        break;
      case "metric":
        menu("Chart metric", metrics, state.metric, "metricSet");
        break;
      case "metricSet":
        state.metric = key;
        state.point = -1;
        dismiss();
        render(true);
        break;
      case "chart":
        state.chart = state.chart === "line" ? "bars" : "line";
        selectPoint(state.point);
        break;
      case "comparison":
        comparison();
        break;
      case "resetpoint":
        selectPoint(-1);
        break;
      case "ledger":
        ledger();
        break;
      case "heat":
        state.custom = { start: key, end: key };
        selectPeriod(key === view.today ? "today" : "custom");
        break;
      case "day":
        dayDetail(key == null ? state.point : i);
        break;
      case "inspect":
        state.custom = { start: view.days[i].date, end: view.days[i].date };
        selectPeriod(state.custom.start === view.today ? "today" : "custom");
        break;
      case "totals":
        sheet("Token details", totals(view.total));
        break;
      case "cost":
        sheet(
          "Estimated cost",
          kv("Usage cost", money(view.total.cost, true)) +
            kv("Unpriced tokens", num(view.total.unpriced)) +
            note(
              "The hub supplies cost estimates in USD. Subscription fees and top-ups are listed separately in Hub.",
            ) +
            btn("metricSet:cost", "Chart cost", "primary"),
        );
        break;
      case "cache":
        sheet(
          "Cache performance",
          kv("Cache hit rate", pct(rate(view.total))) +
            split(view.total, true) +
            note(
              "Hit rate divides cache reads by known input, including cache reads and writes. Output and unclassified tokens are excluded.",
            ) +
            btn("metricSet:read", "Chart cache reads", "primary"),
        );
        break;
      case "models":
        state.axis = "models";
        state.sort = "tokens";
        selectTab(1);
        break;
      case "group":
        groupDetail(activeGroups[i], state.page === 0 ? "models" : state.axis);
        break;
      case "axis":
        state.axis = key;
        resetList();
        if (key === "projects" && !["tokens", "cost"].includes(state.sort)) state.sort = "tokens";
        render();
        break;
      case "sort":
        menu(
          "Rank by",
          state.axis === "projects" ? { tokens: "Tokens", cost: "Cost" } : breakdownSort,
          state.sort,
          "setSort",
        );
        break;
      case "setSort":
        state.sort = key;
        dismiss();
        render();
        break;
      case "sessionSort":
        menu("Sort sessions", sessionSort, state.sessionSort, "setSessionSort");
        break;
      case "setSessionSort":
        state.sessionSort = key;
        dismiss();
        render();
        break;
      case "session":
        showSession(items[i]);
        break;
      case "find":
        selectTab(2);
        $("filter").value = state.query = decodeURIComponent(key);
        filter();
        break;
      case "more":
        state.limit += 40;
        filter();
        break;
    }
  });
  window.appBack = () => {
    if (state.connecting) return;
    if (modal) dismiss();
    else if (state.query) {
      resetList();
      render();
    } else if (state.page !== 0) selectTab(0);
    else if (state.point !== -1) selectPoint(-1);
    else if (state.demo && live) {
      data = raw = null;
      state.demo = false;
      state.device = null;
      state.mode = "last7";
      state.metric = "tokens";
      welcome();
    } else if (live) window.Native.request("0", "exit", "{}");
  };
  document.addEventListener("visibilitychange", () => {
    if (
      live &&
      !document.hidden &&
      data &&
      !state.demo &&
      !state.connecting &&
      !modal &&
      !state.query &&
      Date.now() - state.synced.getTime() > 120000
    )
      refresh();
  });
  async function start() {
    if (!live) {
      installData(sample(), true);
      render();
      return;
    }
    state.busy = true;
    welcome();
    state.busy = false;
    try {
      const saved = await bridge("config");
      if (saved.connected) {
        state.url = saved.url;
        await refresh();
        return;
      }
    } catch (e) {
      state.error = e.message;
    }
    welcome();
  }
  start();
})();
