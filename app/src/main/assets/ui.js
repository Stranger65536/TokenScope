// Presentation primitives. All hub data goes through text escaping before interpolation.
(function (g) {
  "use strict";
  const { n, rate, speed, array } = Metrics;
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  const paths = {
    home: "M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z",
    layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    chat: "M20.5 11.5a8.5 8.5 0 0 1-8.5 8.6q-2 0-3.5-.7L3 21l1.45-5.5A8.6 8.6 0 1 1 20.5 11.5ZM8 10h8M8 14h5",
    cloud: "M6.5 19A5 5 0 0 1 6 9a6.7 6.7 0 0 1 13-1 5.5 5.5 0 0 1-.5 11z",
    sync: "M20 5v5h-5M4 19v-5h5M19.6 10A8 8 0 0 0 5 8M4.4 14A8 8 0 0 0 19 16",
    settings:
      "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18M8 14h1m4 0h1M8 17h1",
    device: "M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM8 21h8M12 17v4",
    down: "M6 9l6 6 6-6",
    next: "M9 6l6 6-6 6",
    close: "M6 6l12 12M18 6L6 18",
    up: "M5 18L18 5M7 5h11v11",
    fall: "M5 6l13 13M7 19h11V8",
    cost: "M12 2v20M17.5 6.5q-1.5-2-5.5-2C5.3 4.5 5 11 12 12c7 1 6.7 7.5 0 7.5q-4.5 0-6-2.5",
    cache: "M13 2L4 14h7l-1 8 10-12h-8z",
    time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
    search: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.5 15.5L21 21",
    info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 8h.01",
    bars: "M5 19v-6M12 19V4M19 19V8",
    chart: "M3 18l5-8 5 4 8-10",
    check: "M4 12l5 5L20 6",
    lock: "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    folder: "M4 5h6l2 3h8q2 0 2 2v8q0 2-2 2H4q-2 0-2-2V7q0-2 2-2Z",
    cube: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10",
    sort: "M4 6h16M4 12h11M4 18h6",
    arrow: "M3 12h17m-6-6 6 6-6 6",
    eye: "M2 12Q12-4 22 12Q12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    pulse: "M2 12h5l3-9 4 18 3-9h5",
    list: "M4 6h.1M8 6h12M4 12h.1M8 12h12M4 18h.1M8 18h12",
  };
  const icon = (id, size = 20) =>
    `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`;
  const brand = `<div class="brand"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path fill="#69edcb" d="M16 1 31 9 16 17 1 9Z"/><path fill="#33c1a7" d="M1 13 16 21 31 13V17L16 25 1 17Z"/><path fill="#8984ff" d="M1 20 16 28 31 20V24L16 32 1 24Z"/></svg>TokenScope</div>`;
  const colors = ["#6be7c5", "#a199ff", "#ffb27d", "#73b5ff", "#f993b7", "#b8d678", "#77d9ea"];
  const anatomy = [
    ["read", "Cache read", colors[0]],
    ["input", "Uncached input", colors[1]],
    ["write", "Cache write", colors[2]],
    ["out", "Output", colors[3]],
    ["unknown", "Unclassified", "#8592a6"],
  ];
  const metrics = {
    tokens: "Total tokens",
    cost: "Estimated cost",
    read: "Cache read",
    input: "Uncached input",
    write: "Cache write",
    out: "Output tokens",
    unknown: "Unclassified",
  };
  const num = (v, places = 0) =>
    v == null ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: places });
  const short = (v, places = 2) => {
    if (v == null) return "—";
    const u = ["", "K", "M", "B", "T", "Q"];
    let idx = 0;
    while (v >= 999.995 && idx < u.length - 1) {
      v /= 1000;
      idx++;
    }
    return num(v, idx ? places : 0) + u[idx];
  };
  const money = (v, full = false) =>
    v == null
      ? "—"
      : v > 0 && v < 0.000001
        ? "<$0.000001"
        : "$" +
          (v >= 10000 && !full
            ? short(v, 1)
            : n(v).toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: full || (v > 0 && v < 0.01) ? 6 : 2,
              }));
  const pct = (v) => (v == null ? "—" : num(v, 1) + "%");
  const duration = (ms) =>
    !ms
      ? "—"
      : ms >= 3600000
        ? Math.floor(ms / 3600000) + "h " + Math.floor((ms % 3600000) / 60000) + "m"
        : ms >= 60000
          ? Math.floor(ms / 60000) + "m"
          : Math.max(1, Math.floor(ms / 1000)) + "s";
  const value = (k, v, full = false) => (k === "cost" ? money(v, full) : full ? num(v) : short(v));
  const date = (str, fmt = { month: "short", day: "numeric" }) =>
    !str
      ? "—"
      : new Date((str.length === 7 ? str + "-01" : str) + "T12:00:00Z").toLocaleDateString("en-US", {
          ...fmt,
          timeZone: "UTC",
        });
  const stamp = (t) =>
    !t || !Number.isFinite(Date.parse(t))
      ? "—"
      : new Date(t).toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
  const tool = (s) =>
    ({
      codex: "Codex",
      claude: "Claude Code",
      opencode: "OpenCode",
      gemini: "Gemini",
      cursor: "Cursor",
      copilot: "GitHub Copilot",
    })[s] || String(s || "Unknown");
  const btn = (act, content, cls = "", aria = "") =>
    `<button type="button" data-action="${esc(act)}" class="${cls}" ${aria ? 'aria-label="' + esc(aria) + '"' : ""}>${content}</button>`;
  const ib = (act, id, label, more = "") => btn(act, icon(id), "iconbtn " + more, label);
  const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`;
  const note = (t) => (t ? `<div class="note">${icon("info", 16)}<span>${esc(t)}</span></div>` : "");
  const empty = (id, title, desc) =>
    `<div class="empty">${icon(id, 30)}<h3>${esc(title)}</h3><p>${esc(desc)}</p></div>`;
  const tag = (label, tint = "") => `<span class="tag ${tint}">${esc(label)}</span>`;
  const dot = (color) => `<i class="dot" style="background:${color}"></i>`;
  const meter = (percent, color) =>
    `<div class="meter"><i style="width:${Math.min(100, n(percent))}%;background:${color}"></i></div>`;
  function split(v, full = false) {
    const parts = anatomy.filter(([k]) => k !== "unknown" || v.unknown);
    if (v.tokens && v.unknown === v.tokens)
      return note("This record contains only a total. Its token categories weren’t synced.");
    return `<div class="rail">${parts.map(([k, , color]) => (v[k] ? `<i style="flex:${n(v[k])};background:${color}"></i>` : "")).join("")}</div>
    <div class="legend">${parts.map(([k, label, color]) => `<div>${dot(color)}<span>${label}</span><b>${value(k, v[k], full)}</b><small>${v.tokens ? pct((v[k] * 100) / v.tokens) : "—"}</small></div>`).join("")}</div>
    ${v.unknown ? note("Unclassified tokens lack a reliable split. Other categories show known amounts only.") : ""}`;
  }
  function totals(v) {
    return (
      kv("Tokens", num(v.tokens)) +
      kv("Estimated cost", money(v.cost, true)) +
      (v.unpriced ? kv("Unpriced tokens", num(v.unpriced)) : "") +
      split(v, true) +
      kv(
        "Known input incl. cache",
        v.tokens && v.unknown === v.tokens ? "—" : num(v.read + v.write + v.input),
      ) +
      kv("Known misses incl. writes", v.tokens && v.unknown === v.tokens ? "—" : num(v.write + v.input)) +
      kv("Hit rate on known input", pct(rate(v))) +
      (v.duration
        ? kv("Timed output", num(v.timed)) +
          kv("Generation time", duration(v.duration)) +
          kv("Timed output rate", num(speed(v), 1) + " tok/s")
        : "")
    );
  }
  function scale(max) {
    if (!max) return 1;
    const unit = 10 ** Math.floor(Math.log10(max));
    return (Math.ceil((max / unit) * 2) * unit) / 2;
  }
  // A shape-preserving cubic curve. Slopes vanish at local extrema, so peaks never overshoot.
  function curve(x, y) {
    const d = y.slice(1).map((v, i) => v - y[i]);
    const m = y.map((_, i) =>
      i === 0
        ? d[0]
        : i === y.length - 1
          ? d[i - 1]
          : d[i - 1] * d[i] <= 0
            ? 0
            : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]),
    );
    let path = "M" + x[0] + "," + y[0];
    for (let i = 1; i < x.length; i++) {
      const w = (x[i] - x[i - 1]) / 3;
      path += `C${x[i - 1] + w},${y[i - 1] + m[i - 1] / 3} ${x[i] - w},${y[i] - m[i] / 3} ${x[i]},${y[i]}`;
    }
    return path;
  }
  const xLabel = (d, len) =>
    d.length === 7
      ? date(d, { month: "short", year: len > 12 ? "2-digit" : undefined })
      : len <= 7
        ? date(d, { weekday: "short" })
        : date(d);
  function plot(days, k, style = "line", at = -1, id = "primary", color = colors[0]) {
    if (days.length < 2) return "";
    const len = days.length,
      top = scale(Math.max(...days.map((d) => d[k]))),
      bars = style === "bars";
    const x = days.map((_, i) => (bars ? ((i + 0.5) * 300) / len : (i * 300) / (len - 1)));
    const y = days.map((v) => +(112 - (104 * n(v[k])) / top).toFixed(2)),
      path = curve(x, y);
    const active = at < 0 ? len - 1 : at;
    const indexes = Array.from(
      { length: Math.min(len, len <= 7 && days[0].date.length !== 7 ? 7 : 4) },
      (_, i, a) => i,
    );
    const labels = indexes.map((i) => Math.round((i * (len - 1)) / (indexes.length - 1)));
    const line = `<path d="${path}L300 112H0Z" fill="url(#gradient-${id})"/><path d="${path}" fill="none" stroke="${color}" stroke-width="2.7" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
      <circle cx="${x[active]}" cy="${y[active]}" r="9" fill="${color}" opacity=".16"/><circle cx="${x[active]}" cy="${y[active]}" r="4.5" stroke="#10241F" stroke-width="2" fill="${color}"/>`;
    const columns = bars
      ? x
          .map(
            (pos, i) =>
              `<rect x="${pos - 105 / len}" y="${y[i]}" width="${210 / len}" height="${112 - y[i]}" fill="${color}" opacity="${active === i ? 1 : 0.63}" rx="${Math.min(4, 75 / len)}"/>`,
          )
          .join("")
      : "";
    const axisFmt = (v) => (k === "cost" ? money(v) : short(v, 1));
    return `<div class="plot">
      <div class="axis">${[1, 0.5, 0].map((f) => `<span>${axisFmt(top * f)}</span>`).join("")}</div>
      <div class="graph" ${id === "primary" ? 'id="graph" tabindex="0" role="slider" aria-label="Explore usage by date" aria-valuemin="1" aria-valuemax="' + len + '" aria-valuenow="' + (active + 1) + '" aria-valuetext="' + esc(days[active].date + " · " + value(k, days[active][k], true)) + '"' : ""}>
      <svg viewBox="0 0 300 120" preserveAspectRatio="none" width="100%" height="100%">
      <defs><linearGradient id="gradient-${id}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>
      ${[8, 60, 112].map((h) => `<path d="M0 ${h}H300" stroke="#35434c" stroke-width=".8" stroke-dasharray="3 4"/>`).join("")}
      ${at >= 0 ? `<path d="M${x[active]} 8V112" stroke="${color}" opacity=".7" stroke-dasharray="3 3"/>` : ""}
      ${bars ? columns : line}</svg>
      <div class="xlabels">${labels.map((i) => `<small style="left:${x[i] / 3}%">${xLabel(days[i].date, len)}</small>`).join("")}</div></div>
      </div>`;
  }
  g.UI = {
    esc,
    icon,
    brand,
    colors,
    anatomy,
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
  };
})(globalThis);
