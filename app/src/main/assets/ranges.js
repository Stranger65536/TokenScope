/* Optional Token Monitor detail pages. No response is trusted as executable content.
 * Each device publishes an immutable revision. Only merge a device after every
 * requested slice is intact, so a mid-download update cannot create partial days.
 */
(() => {
  "use strict";
  const DAY = 86400000;
  const namedRanges = ["yesterday", "week", "last7", "last30"];
  const dict = () => Object.create(null);
  const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  const valid = (condition) => {
    if (!condition) throw new Error("Incomplete detail snapshot");
  };
  const label = (device) => device.displayName || device.deviceId || device.hostname || "Device";
  const devicesFor = (stats, id) =>
    (Array.isArray(stats?.devices) ? stats.devices : []).filter(
      (d) => typeof d?.deviceId === "string" && d.deviceId && (id === null || d.deviceId === id),
    );
  const revisionFor = (revisions, d) =>
    record(revisions) && Object.hasOwn(revisions, d.deviceId) ? revisions[d.deviceId] : null;

  function dates(start, end) {
    for (const day of [start, end]) {
      if (
        !/^\d{4}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day
      )
        return [];
    }
    const length = (Date.parse(end) - Date.parse(start)) / DAY + 1;
    if (length < 1 || length > 31) return [];
    return Array.from({ length }, (_, i) => new Date(Date.parse(start) + i * DAY).toISOString().slice(0, 10));
  }

  // The protocol allows 64 daily pages or 32 legacy/project pages per device,
  // about 512 KiB per page. Bound the whole mobile request as well.
  function reader(get) {
    let requestsLeft = 160;
    let charsLeft = 40 * 1024 * 1024;
    return async (path) => {
      valid(requestsLeft-- > 0 && charsLeft > 0 && path.length < 4096);
      const body = await get(path);
      valid(record(body));
      charsLeft -= JSON.stringify(body).length;
      valid(charsLeft >= 0);
      return body;
    };
  }

  async function pages(read, base, revision, first, length, visit) {
    const path = base + "&revision=" + encodeURIComponent(revision) + "&page=";
    for (let i = first; i < first + length; i += 3) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(3, first + length - i) }, (_, offset) => read(path + (i + offset))),
      );
      for (const [offset, page] of batch.entries()) {
        valid(
          (page.revision === undefined || page.revision === revision) &&
            (page.page === undefined || page.page === i + offset) &&
            Array.isArray(page.rows) &&
            page.rows.length > 0 &&
            page.rows.length <= 20000,
        );
        for (const row of page.rows) visit(row, i + offset);
      }
    }
  }

  // Keep arbitrary model, project and accounting keys out of Object.prototype.
  function sumFields(target, source, fields) {
    for (const key of fields) {
      const n = source[key];
      if (Number.isFinite(n) && n >= 0) target[key] = (target[key] || 0) + n;
    }
  }

  function sumMaps(target, source, fields) {
    for (const field of fields) {
      if (record(source[field]))
        sumFields((target[field] ||= dict()), source[field], Object.keys(source[field]));
    }
  }

  function addProject(projects, key, row) {
    const target = (projects[key] ||= { label: row.label || key });
    if (row.label && row.label < target.label) target.label = row.label;
    sumFields(target, row, ["tokens", "costUsd", "unpricedTokens"]);
    sumMaps(target, row, ["clients", "models"]);
  }

  const components = ["totalTokens", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"];
  const counters = [
    ...components,
    "costUsd",
    "unpricedTokens",
    "messageCount",
    "reasoningTokens",
    "timedOutputTokens",
    "timedDurationMs",
  ];
  const time = (value) => Date.parse(value) || 0;

  function addSession(sessions, key, row, name) {
    const target = (sessions[key] ||= { client: row.client, sessionId: row.sessionId, names: new Set() });
    target.names.add(name);
    sumFields(target, row, counters);
    sumMaps(target, row, ["models", "modelCosts", "providers"]);
    for (const [model, parts] of Object.entries(
      record(row.modelTokenComponents) ? row.modelTokenComponents : {},
    )) {
      if (record(parts))
        sumFields(((target.modelTokenComponents ||= dict())[model] ||= {}), parts, components);
    }
    for (const field of [
      "projectId",
      "projectLabel",
      "title",
      "sessionKind",
      "parentSessionId",
      "parentClient",
      "usageSource",
      "usageCoverage",
    ]) {
      if (row[field]) target[field] ||= row[field];
    }
    if (time(row.startedAt) && (!target.startedAt || time(row.startedAt) < time(target.startedAt))) {
      target.startedAt = row.startedAt;
    }
    // Context occupancy, turn state and prompt cache are snapshots, not counters.
    const latest = time(row.lastUsedAt) >= time(target.lastUsedAt);
    if (row.contextWindow > 0 && (latest || !target.contextWindow)) {
      target.contextWindow = row.contextWindow;
      target.contextTokens = row.contextTokens;
    }
    if (latest) {
      if (row.lastUsedAt) target.lastUsedAt = row.lastUsedAt;
      for (const field of ["latestModel", "reasoningEffort", "turnEnded", "waitingForInput", "promptCache"]) {
        if (Object.hasOwn(row, field)) target[field] = row[field];
      }
    }
    target.archived = target.archived !== false && row.archived === true;
  }

  async function fetchSlices(device, revision, days, read) {
    valid(typeof revision === "string" && revision.length > 0 && revision.length <= 128);
    const base = "/api/fixed-ranges?deviceId=" + encodeURIComponent(device.deviceId) + "&daily=1";
    const index = await read(base);
    valid(index.revision === revision && record(index.ranges));
    if (index.observedAt && device.updatedAt) valid(index.observedAt === device.updatedAt);
    const ranges = index.ranges;
    // Old hubs ignore daily=1 and supply names. Only use an exact date match.
    const named = namedRanges.find(
      (key) => ranges[key]?.start === days[0] && ranges[key].end === days[days.length - 1],
    );
    const keys = named ? [named] : days;
    const maxPages = named ? 32 : 64;
    const slices = [];
    let nextPage;
    for (const key of keys) {
      const info = ranges[key];
      valid(
        record(info) &&
          (named || (info.start === key && info.end === key)) &&
          count(info.totals?.totalTokens) &&
          count(info.sessions) &&
          count(info.projects) &&
          count(info.firstPage) &&
          count(info.pageCount) &&
          (nextPage === undefined || nextPage === info.firstPage) &&
          (info.pageCount === 0) === (info.projects + info.sessions === 0),
      );
      nextPage = info.firstPage + info.pageCount;
      valid(nextPage <= maxPages && (index.pageCount === undefined || nextPage <= index.pageCount));
      slices.push({ key, info, sessions: dict(), projects: dict() });
    }
    // Batch consecutive pages even when each date fits on just one page.
    const first = slices[0].info.firstPage;
    const owners = slices.flatMap((slice) => Array(slice.info.pageCount).fill(slice));
    await pages(read, base, revision, first, owners.length, (tuple, page) => {
      const slice = owners[page - first];
      valid(Array.isArray(tuple) && tuple.length === 4);
      const [range, kind, key, row] = tuple;
      valid(
        range === slice.key &&
          (kind === "sessions" || kind === "projects") &&
          typeof key === "string" &&
          key &&
          !Object.hasOwn(slice[kind], key) &&
          record(row),
      );
      if (kind === "sessions")
        valid(
          count(row.totalTokens) &&
            typeof row.client === "string" &&
            typeof row.sessionId === "string" &&
            key === row.client + ":" + row.sessionId,
        );
      else valid(count(row.tokens));
      slice[kind][key] = row;
    });
    for (const slice of slices) {
      const { info } = slice;
      valid(
        Object.keys(slice.sessions).length === info.sessions &&
          Object.keys(slice.projects).length === info.projects,
      );
    }
    return slices;
  }

  async function load(stats, start, end, get, deviceId = null) {
    const days = dates(start, end);
    const devices = devicesFor(stats, deviceId);
    const revision = (d) => revisionFor(stats?.fixedRangeRevisions, d);
    if (!days.length || !devices.some(revision)) return null;
    const read = reader(get);
    const sessions = dict(),
      projects = dict(),
      periods = [],
      notes = [];
    const seen = new Set();
    for (const device of devices) {
      const name = label(device);
      if (seen.has(device.deviceId)) continue;
      seen.add(device.deviceId);
      if (!revision(device)) {
        if (device.periods?.allTime?.totalTokens !== 0) notes.push(name + " has no range details.");
        continue;
      }
      let slices;
      try {
        slices = await fetchSlices(device, revision(device), days, read);
      } catch {
        notes.push(name + " could not supply the complete date range.");
        continue;
      }
      if (device.projectsEnabled === false) notes.push("Project tracking is off on " + name + ".");
      for (const slice of slices) {
        periods.push(slice.info.totals);
        for (const [key, row] of Object.entries(slice.sessions)) addSession(sessions, key, row, name);
        for (const [key, row] of Object.entries(slice.projects)) addProject(projects, key, row);
      }
    }
    if (!periods.length) return null;
    for (const session of Object.values(sessions)) {
      session.deviceName = [...session.names].join(", ");
      delete session.names;
    }
    return { sessions, projects, periods, partial: notes.length > 0, notes };
  }

  async function projectRows(device, revision, read) {
    valid(typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision));
    const base = "/api/all-time-projects?deviceId=" + encodeURIComponent(device.deviceId);
    const index = await read(base);
    valid(
      index.revision === revision && count(index.pageCount) && index.pageCount >= 1 && index.pageCount <= 32,
    );
    const rows = [];
    let previous = "";
    await pages(read, base, revision, 0, index.pageCount, (tuple) => {
      valid(
        Array.isArray(tuple) &&
          tuple.length === 2 &&
          typeof tuple[0] === "string" &&
          tuple[0] > previous &&
          record(tuple[1]) &&
          count(tuple[1].tokens),
      );
      previous = tuple[0];
      rows.push(tuple);
    });
    const bytes = new TextEncoder().encode(JSON.stringify(rows));
    const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    valid(Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("") === revision);
    return rows;
  }

  // Return a replacement map: each device contributes its own inline rollup OR
  // the separately published rows, never both and never the aggregate again.
  async function allProjects(stats, get, deviceId = null) {
    const devices = devicesFor(stats, deviceId);
    const revision = (d) => revisionFor(stats?.allTimeProjectRevisions, d);
    if (!devices.some(revision)) return null;
    const read = reader(get);
    const projects = dict(),
      notes = [],
      seen = new Set();
    let recovered = false;
    for (const device of devices) {
      if (seen.has(device.deviceId)) continue;
      seen.add(device.deviceId);
      const name = label(device);
      const period = device.periods?.allTime;
      if (device.projectsEnabled === false) {
        if (period?.totalTokens !== 0) notes.push("Project tracking is off on " + name + ".");
        continue;
      }
      let rows = Object.entries(period?.projects || {});
      if (device.allTimeProjectsIncomplete) {
        notes.push(name + " has incomplete project attribution.");
      } else if (revision(device)) {
        try {
          rows = await projectRows(device, revision(device), read);
          recovered = true;
        } catch {
          notes.push(name + " project pages could not be verified.");
        }
      } else if (device.allTimeProjectsOmitted) {
        notes.push(name + " omitted its project breakdown.");
      }
      for (const [key, row] of rows) if (record(row) && count(row.tokens)) addProject(projects, key, row);
    }
    if (!recovered && !Object.keys(projects).length) return null;
    return { projects, partial: notes.length > 0, notes };
  }

  globalThis.RangeClient = Object.freeze({ load, allProjects });
})();
