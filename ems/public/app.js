const $ = (s) => document.querySelector(s);
import { catalog } from "./catalog.js";
const labels = Object.fromEntries(
  Object.entries(catalog).map(([role, def]) => [role, def.label]),
);
const demo = {
  solar: 4.28,
  home: 1.64,
  grid: -1.44,
  battery: -1.2,
  soc: 76,
  solarToday: 18.6,
  importToday: 3.2,
  exportToday: 8.4,
  price: 0.248,
  ev: 0,
  evSoc: 58,
};
let lastDashboard = null,
  forecastExpanded = false;
let liveSource = null,
  liveConnected = false,
  historySamples = [],
  historyRole = null;
let state = {
    authenticated: false,
    configured: false,
    loginRequired: false,
    mapping: {},
  },
  entities = [],
  busy = false,
  chartGeneration = 0;
const number = (n, d = 2) =>
  n === null || n === undefined
    ? "—"
    : new Intl.NumberFormat("nl-NL", {
        maximumFractionDigits: d,
        minimumFractionDigits: d,
      }).format(n);
function showNotice(message) {
  $("#notice").textContent = message;
  $("#notice").hidden = !message;
}
async function api(route, body) {
  const r = await fetch("./api/" + route, {
    credentials: "same-origin",
    headers: body
      ? { "Content-Type": "application/json", "X-EMS-Request": "1" }
      : {},
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) {
    if (r.status === 401) state.authenticated = false;
    throw new Error(data.error || "Verzoek mislukt.");
  }
  return data;
}
function view(name) {
  const chartPanel = $(".chart-panel");
  if (name === "history") $("#history").append(chartPanel);
  else if (name === "overview") $("#overview").append(chartPanel);
  document
    .querySelectorAll(".view")
    .forEach((el) => (el.hidden = el.id !== name));
  document.querySelectorAll("[data-view]").forEach((el) => {
    el.classList.toggle("active", el.dataset.view === name);
    el.setAttribute(
      "aria-current",
      el.dataset.view === name ? "page" : "false",
    );
  });
  updateNavLens();
}

// A single moving surface keeps adjacent navigation controls visually grouped.
function updateNavLens() {
  const nav = $(".sidebar nav");
  const active = nav.querySelector(".active");
  const lens = nav.querySelector(".nav-lens");
  if (!active || !lens || !active.offsetWidth) return;
  lens.style.width = `${active.offsetWidth}px`;
  lens.style.height = `${active.offsetHeight}px`;
  lens.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
  nav.classList.add("lens-ready");
}
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(updateNavLens).observe($(".sidebar nav"));
}
updateNavLens();

const systemTheme = matchMedia("(prefers-color-scheme: light)");
function applyTheme(selection) {
  const theme =
    selection === "system"
      ? systemTheme.matches
        ? "light"
        : "dark"
      : selection;
  document.documentElement.dataset.theme = theme;
  $("meta[name=theme-color]").setAttribute(
    "content",
    theme === "light" ? "#dfe3eb" : "#242329",
  );
  $("#theme-select").value = selection;
}
let savedTheme = "dark";
try {
  savedTheme = localStorage.getItem("ems-theme") || "dark";
} catch {}
if (!["dark", "light", "system"].includes(savedTheme)) savedTheme = "dark";
applyTheme(savedTheme);
$("#theme-select").addEventListener("change", (event) => {
  savedTheme = event.target.value;
  applyTheme(savedTheme);
  try {
    localStorage.setItem("ems-theme", savedTheme);
  } catch {}
});
systemTheme.addEventListener?.("change", () => {
  if (savedTheme === "system") applyTheme("system");
});

// Only the specular layer follows the pointer; text and hit targets stay still.
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const transparencyPreference = matchMedia(
  "(prefers-reduced-transparency: reduce)",
);
const contrastPreference = matchMedia("(prefers-contrast: more)");
for (const surface of document.querySelectorAll(
  ".sidebar.glass, .energy-toolbar",
)) {
  let frame = 0;
  let pointer = null;
  const reset = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointer = null;
    surface.style.removeProperty("--light-x");
    surface.style.removeProperty("--light-y");
  };
  surface.addEventListener("pointermove", (event) => {
    if (
      event.pointerType !== "mouse" ||
      motionPreference.matches ||
      transparencyPreference.matches ||
      contrastPreference.matches ||
      document.body.classList.contains("reduced")
    )
      return;
    pointer = { x: event.clientX, y: event.clientY };
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!pointer) return;
      const bounds = surface.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const clamp = (value) => Math.max(0, Math.min(100, value));
      surface.style.setProperty(
        "--light-x",
        `${clamp(((pointer.x - bounds.left) / bounds.width) * 100)}%`,
      );
      surface.style.setProperty(
        "--light-y",
        `${clamp(((pointer.y - bounds.top) / bounds.height) * 100)}%`,
      );
    });
  });
  for (const event of ["pointerleave", "pointercancel", "focusout"])
    surface.addEventListener(event, reset);
  motionPreference.addEventListener?.("change", reset);
  transparencyPreference.addEventListener?.("change", reset);
  contrastPreference.addEventListener?.("change", reset);
  document.addEventListener("visibilitychange", reset);
}
document
  .querySelectorAll("[data-view]")
  .forEach((el) => el.addEventListener("click", () => view(el.dataset.view)));
$(".brand").addEventListener("click", () => view("overview"));

$("#date").textContent = new Intl.DateTimeFormat("nl-NL", {
  weekday: "long",
  day: "numeric",
  month: "long",
})
  .format(new Date())
  .toUpperCase();
function metric(id, value, unit, d = 2) {
  const el = $("#" + id);
  el.replaceChildren(document.createTextNode(number(value, d)));
  const small = document.createElement("small");
  small.textContent = " " + unit;
  el.append(small);
}
function render(values, live = false, updatedAt) {
  for (const role of ["solar", "home", "grid"])
    metric(role + "-value", values[role], "kW");
  metric("soc-value", values.soc, "%", 0);
  for (const role of ["solarToday", "importToday", "exportToday"])
    $("#" + role + "-value").textContent = number(values[role], 1) + " kWh";
  $("#price-value").textContent =
    values.price == null ? "—" : "€ " + number(values.price, 3) + " / kWh";
  metric("ev-value", values.ev, "kW");
  metric("evSoc-value", values.evSoc, "%", 0);
  $("#battery-fill").style.width =
    `${Math.max(0, Math.min(100, values.soc || 0))}%`;
  $("#grid-caption").textContent =
    values.grid == null
      ? "Geen meetwaarde"
      : values.grid < 0
        ? "Je levert terug"
        : "Je neemt af";
  $("#battery-caption").textContent =
    values.battery == null
      ? "Geen vermogenssensor"
      : Math.abs(values.battery) < 0.01
        ? "Stand-by"
        : (values.battery < 0 ? "Laden · " : "Ontladen · ") +
          number(Math.abs(values.battery)) +
          " kW";
  for (const role of ["solar", "grid", "home", "battery"])
    $("#flow-" + role).textContent = number(values[role]) + " kW";
  $("#flow-load").textContent = number(values.home) + " kW";
  $("#flow-status").textContent = live ? "LIVE" : "DEMO";
  $("#mode").textContent = live ? "Live verbonden" : "Voorbeeldweergave";
  $("#demo-note").hidden = live;
  $("#side-status").textContent = live ? "Verbonden" : "Nog niet verbonden";
  $("#updated").textContent = live
    ? "Bijgewerkt " +
      new Date(updatedAt).toLocaleTimeString("nl-NL", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "Voorbeelddata";
  $("#balance-label").textContent = live
    ? "Positief net = afname · positief batterij = ontladen"
    : "Voorbeeld van een zonnige middag";
}
function svg(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
function chart(points, unit = "kW", isDemo = false) {
  const el = $("#chart");
  el.replaceChildren();
  $("#chart-empty").hidden = points.some((p) => p.value !== null);
  $("#chart-unit").textContent =
    `Vermogen in ${unit}${isDemo ? " · voorbeelddata" : ""}`;
  const valid = points.filter((p) => p.value !== null);
  if (!valid.length) return;
  const lo = valid.reduce((v, p) => Math.min(v, p.value), 0),
    hi = valid.reduce((v, p) => Math.max(v, p.value), 0.1),
    range = hi - lo;
  const start = Date.now() - 86400000;
  const y = (v) => 160 - ((v - lo) / range) * 140,
    x = (t) => Math.max(0, Math.min(1000, ((t - start) / 86400000) * 1000));
  for (let i = 0; i < 4; i++) {
    const value = lo + (range * i) / 3;
    el.append(
      svg("line", {
        x1: 0,
        x2: 1000,
        y1: y(value),
        y2: y(value),
        stroke: "var(--chart-grid)",
        "stroke-dasharray": "4 6",
      }),
    );
    const label = svg("text", {
      x: 0,
      y: y(value) - 5,
      fill: "var(--quiet)",
      "font-size": 11,
    });
    label.textContent = number(value, 1);
    el.append(label);
  }
  let d = "",
    pen = false;
  for (const p of points) {
    if (p.value === null) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(p.time).toFixed(2)},${y(p.value).toFixed(2)} `;
    pen = true;
  }
  el.append(
    svg("path", {
      d,
      fill: "none",
      stroke: "var(--chart-line)",
      "stroke-width": 2.5,
      "stroke-linejoin": "round",
      "vector-effect": "non-scaling-stroke",
    }),
  );
}
async function loadChart() {
  const generation = ++chartGeneration;
  if (!state.authenticated || !state.configured) {
    chart(
      Array.from({ length: 97 }, (_, i) => ({
        time: Date.now() - 86400000 + i * 900000,
        value:
          Math.max(0, Math.sin(((i - 24) / 60) * Math.PI) * 4.5) *
          (1 + 0.12 * Math.sin(i * 1.6)),
      })),
      "kW",
      true,
    );
    return;
  }
  try {
    const role = $("#chart-role").value,
      rows = await api("history?role=" + role);
    if (generation !== chartGeneration) return;
    historySamples = rows
      .map((p) => ({ time: Date.parse(p.time), value: p.value }))
      .filter((p) => Number.isFinite(p.time));
    historyRole = role;
    chart(historySamples);
  } catch (e) {
    if (generation !== chartGeneration) return;
    chart([]);
    $("#chart-empty").textContent = e.message;
  }
}
const euro = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("nl-NL", {
        style: "currency",
        currency: "EUR",
      }).format(value);
function formatted(role, value) {
  if (value == null) return "—";
  if (role === "evDeadline" && /^\d{2}:\d{2}:\d{2}$/.test(value))
    return value.slice(0, 5);
  const type = catalog[role]?.type;
  if (type === "money") return euro(value);
  if (type === "boolean") return value ? "Aan" : "Uit";
  if (type === "text")
    return (
      {
        disconnected: "Niet aangesloten",
        charging: "Laden",
        connected: "Aangesloten",
        connected_requesting: "Aangesloten · wacht op laden",
        connected_finished: "Aangesloten · laden afgerond",
        Optimal: "Optimaal schema beschikbaar",
        completed: "Voltooid",
        waiting: "Wachten",
      }[value] || String(value)
    );
  const suffix =
    {
      power: " kW",
      energy: " kWh",
      percent: "%",
      gas: " m³",
      price: " / kWh",
      gasPrice: " / m³",
    }[type] || "";
  return (
    (["price", "gasPrice"].includes(type) ? "€ " : "") +
    number(
      value,
      type === "percent" ? 0 : ["price", "gasPrice"].includes(type) ? 3 : 2,
    ) +
    suffix
  );
}
function renderDetails(result) {
  lastDashboard = result;
  const values = result.values,
    live = result.mode === "live";
  document.querySelectorAll("[data-soc]").forEach((meter) => {
    const value = values[meter.dataset.soc];
    meter.value = value ?? 0;
    meter.hidden = value == null;
  });
  document
    .querySelectorAll("[data-value]")
    .forEach(
      (el) =>
        (el.textContent = formatted(
          el.dataset.value,
          values[el.dataset.value],
        )),
    );
  document
    .querySelectorAll("[data-finance]")
    .forEach(
      (el) => (el.textContent = euro(result.finance?.[el.dataset.finance])),
    );
  $("#ev-connection").textContent =
    values.evPlugged == null
      ? "—"
      : values.evPlugged
        ? "Ingeplugd"
        : "Niet ingeplugd";
  $("#ev-target").textContent =
    values.evTarget === 0
      ? "Geen verplichte laadbeurt"
      : formatted("evTarget", values.evTarget);
  const status = $("#ems-status");
  status.replaceChildren();
  for (const [text, active, warning] of [
    ["EMS actief", values.emsActive, false],
    ["Netladen", values.gridCharging, false],
    ["Netimport noodstop", values.emergencyStop, true],
  ]) {
    const item = document.createElement("span");
    item.className =
      "status-chip" +
      (active ? " is-active" : "") +
      (active && warning ? " is-warning" : "");
    item.textContent =
      text + ": " + (active == null ? "onbekend" : active ? "aan" : "uit");
    status.append(item);
  }
  const cards = $("#battery-cards");
  cards.replaceChildren();
  for (const [prefix, name] of [
    ["batteryDining", "Eetkamer"],
    ["batteryUpstairs", "Boven"],
    ["batteryLiving", "Woonkamer"],
  ]) {
    const card = document.createElement("article");
    card.className = "panel battery-card";
    const heading = document.createElement("h2");
    heading.textContent = "Marstek · " + name;
    const connection = document.createElement("p");
    connection.className = "muted";
    connection.textContent =
      values[prefix + "Online"] == null
        ? "Verbinding onbekend"
        : values[prefix + "Online"]
          ? "Verbonden"
          : "Niet bereikbaar";
    const charge = document.createElement("strong");
    charge.className = "battery-percent";
    charge.textContent = formatted(prefix + "Soc", values[prefix + "Soc"]);
    const track = document.createElement("div");
    track.className = "battery-track";
    const fill = document.createElement("span");
    fill.style.width =
      Math.max(0, Math.min(100, values[prefix + "Soc"] || 0)) + "%";
    track.append(fill);
    const stored = document.createElement("p");
    stored.className = "muted";
    stored.textContent =
      formatted(prefix + "Stored", values[prefix + "Stored"]) + " opgeslagen";
    const power = document.createElement("p");
    const value = values[prefix + "Power"];
    power.textContent =
      value == null
        ? "Geen vermogensmeting"
        : Math.abs(value) < 0.01
          ? "Stand-by"
          : (value < 0 ? "Laden · " : "Ontladen · ") +
            number(Math.abs(value)) +
            " kW";
    card.append(heading, connection, charge, track, stored, power);
    cards.append(card);
  }
  const mapped = Object.values(result.health || {}),
    unavailable = Object.entries(result.health || {}).filter(
      ([, h]) => !h.available,
    );
  $("#sensor-health").textContent = live
    ? `${mapped.length - unavailable.length} van ${mapped.length} gekoppelde sensoren beschikbaar.` +
      (unavailable.length
        ? " Controleer: " +
          unavailable.map(([role]) => catalog[role].label).join(", ") +
          "."
        : "")
    : "Log in om de beschikbaarheid van je sensoren te controleren.";
  const paths = [
    [".solar-line", values.solar, false],
    [".grid-line", values.grid, false],
    [".home-line", values.home, false],
    [".battery-line", values.battery, true],
  ];
  for (const [selector, value, reverse] of paths) {
    const path = $(selector);
    path.classList.toggle(
      "flow-active",
      live && value != null && Math.abs(value) > 0.03,
    );
    path.classList.toggle("flow-reverse", reverse ? value > 0 : value < 0);
  }
  $("#solar-caption").textContent = live
    ? "Gemeten PV-vermogen"
    : "Actuele opwek · voorbeeld";
  renderForecast(result.planning, live);
}
function renderForecast(planning, live) {
  const rows = planning?.rows || [],
    body = $("#forecast-rows");
  body.replaceChildren();
  $("#forecast-status").textContent = !live
    ? "Log in voor jouw actuele planning."
    : !rows.length
      ? "Geen kwartierprognose beschikbaar."
      : (planning.stale
          ? "Let op: deze prognose is ouder dan 35 minuten. "
          : "") +
        "Bijgewerkt " +
        new Date(planning.updatedAt).toLocaleString("nl-NL", {
          timeZone: "Europe/Amsterdam",
        }) +
        ".";
  const visible = forecastExpanded ? rows : rows.slice(0, 16);
  for (const row of visible) {
    const tr = document.createElement("tr");
    const time = document.createElement("th");
    time.scope = "row";
    time.textContent = new Date(row.time).toLocaleString("nl-NL", {
      timeZone: "Europe/Amsterdam",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    tr.append(time);
    for (const role of [
      "forecastPrice",
      "forecastBattery",
      "forecastEv",
      "forecastPv",
      "forecastGrid",
    ]) {
      const td = document.createElement("td");
      td.textContent = formatted(role, row[role]);
      if (
        role === "forecastBattery" &&
        row[role] != null &&
        Math.abs(row[role]) > 0.08
      )
        td.className = row[role] < 0 ? "charging" : "discharging";
      tr.append(td);
    }
    body.append(tr);
  }
  const button = $("#forecast-expand");
  button.hidden = rows.length <= 16;
  button.textContent = forecastExpanded
    ? "Toon minder kwartieren"
    : `Toon alle ${rows.length} kwartieren`;
  button.setAttribute("aria-expanded", String(forecastExpanded));
  const graph = $("#forecast-chart");
  graph.replaceChildren();
  $("#forecast-axis").replaceChildren();
  const valid = rows.filter((r) => r.forecastPrice != null);
  if (!valid.length) return;
  const start = Date.parse(rows[0].time),
    end = Date.parse(rows.at(-1).time) + 900000;
  const low = Math.min(0, ...valid.map((r) => r.forecastPrice)),
    high = Math.max(0.01, ...valid.map((r) => r.forecastPrice));
  let d = "",
    pen = false;
  for (const r of rows) {
    if (r.forecastPrice == null) {
      pen = false;
      continue;
    }
    const x = ((Date.parse(r.time) - start) / (end - start)) * 1000,
      y = 160 - ((r.forecastPrice - low) / (high - low)) * 140;
    d += (pen ? "H" : "M") + x.toFixed(2) + (pen ? "V" : ",") + y.toFixed(2);
    pen = true;
  }
  graph.append(
    svg("path", {
      d,
      fill: "none",
      stroke: "var(--sun)",
      "stroke-width": 2,
      "vector-effect": "non-scaling-stroke",
    }),
  );
  for (const value of [low, high]) {
    const text = svg("text", {
      x: 0,
      y: value === low ? 178 : 12,
      fill: "var(--quiet)",
      "font-size": 12,
    });
    text.textContent = "€ " + number(value, 3);
    graph.append(text);
  }
  for (const timestamp of [start, (start + end) / 2, end]) {
    const label = document.createElement("span");
    label.textContent = new Date(timestamp).toLocaleString("nl-NL", {
      timeZone: "Europe/Amsterdam",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    $("#forecast-axis").append(label);
  }
}
$("#forecast-expand").addEventListener("click", () => {
  forecastExpanded = !forecastExpanded;
  renderForecast(lastDashboard?.planning, lastDashboard?.mode === "live");
});
function fields() {
  const wrap = $("#sensor-fields");
  wrap.replaceChildren();
  const groups = new Map();
  for (const section of [
    ...new Set(Object.values(catalog).map((d) => d.section)),
  ]) {
    const details = document.createElement("details");
    details.open = section === "Energie";
    const summary = document.createElement("summary");
    summary.textContent = section;
    details.append(summary);
    const grid = document.createElement("div");
    grid.className = "sensor-fields";
    details.append(grid);
    wrap.append(details);
    groups.set(section, grid);
  }
  for (const [role, label] of Object.entries(labels)) {
    const l = document.createElement("label");
    l.textContent = label;
    const select = document.createElement("select");
    select.name = role;
    select.append(new Option("Niet gekoppeld", ""));
    const definition = catalog[role];
    const candidates = entities.filter((e) =>
      definition.type === "boolean"
        ? /^(binary_sensor|input_boolean)\./.test(e.id)
        : definition.type === "text"
          ? true
          : definition.units.includes(e.unit),
    );
    for (const e of candidates)
      select.append(
        new Option(
          e.name + " (" + e.id + ")" + (e.unit ? " - " + e.unit : ""),
          e.id,
        ),
      );
    if (
      state.mapping[role] &&
      !Array.from(select.options).some((o) => o.value === state.mapping[role])
    )
      select.append(
        new Option(
          state.mapping[role] + " (niet beschikbaar)",
          state.mapping[role],
        ),
      );
    select.value = state.mapping[role] || "";
    l.append(select);
    groups.get(catalog[role].section).append(l);
  }
  for (const k of ["gridInvert", "batteryInvert"])
    $(`[name=${k}]`).checked = !!state.mapping[k];
}
async function loadEntities() {
  entities = await api("entities");
  fields();
}
function acceptDashboard(result) {
  render(result.values, true, result.updatedAt);
  renderDetails(result);
  liveConnected = result.transport === "websocket";
  $("#mode").textContent = liveConnected
    ? "Live verbonden"
    : "Liveverbinding herstellen";
  $("#flow-status").textContent = liveConnected ? "LIVE" : "HERSTELLEN";
  $("#side-status").textContent = liveConnected
    ? "Live via Home Assistant"
    : "Opnieuw verbinden";
  if (!liveConnected)
    document
      .querySelectorAll(".flow-lines path")
      .forEach((p) => p.classList.remove("flow-active"));
  if (historyRole === $("#chart-role").value) {
    const time = Date.parse(result.updatedAt),
      value = result.values[historyRole] ?? null;
    historySamples = historySamples.filter((p) => p.time >= time - 86400000);
    historySamples.push({ time, value });
    chart(historySamples);
  }
}
function disconnectLive() {
  liveSource?.close();
  liveSource = null;
  liveConnected = false;
}
function connectLive() {
  if (liveSource || typeof EventSource === "undefined") return;
  liveSource = new EventSource("./api/events");
  liveSource.addEventListener("dashboard", (event) => {
    try {
      acceptDashboard(JSON.parse(event.data));
      showNotice("");
    } catch {
      showNotice("Live-update kon niet worden verwerkt.");
    }
  });
  liveSource.addEventListener("connection", (event) => {
    liveConnected = JSON.parse(event.data).connected;
    if (!liveConnected) {
      $("#mode").textContent = "Liveverbinding herstellen";
      $("#flow-status").textContent = "HERSTELLEN";
      document
        .querySelectorAll(".flow-lines path")
        .forEach((p) => p.classList.remove("flow-active"));
    }
  });
  liveSource.onerror = () => {
    liveConnected = false;
    $("#mode").textContent = "Liveverbinding herstellen";
    $("#flow-status").textContent = "OFFLINE";
    document
      .querySelectorAll(".flow-lines path")
      .forEach((p) => p.classList.remove("flow-active"));
  };
}
async function refresh() {
  if (busy) return;
  busy = true;
  $("#refresh").disabled = true;
  try {
    state = await api("status");
    $("#login-button").textContent = state.authenticated
      ? "Uitloggen"
      : "Inloggen";
    if (state.authenticated && state.configured) {
      const result = await api("dashboard");
      acceptDashboard(result);
      connectLive();
      showNotice("");
    } else {
      disconnectLive();
      render(demo);
      renderDetails({
        values: demo,
        finance: {},
        planning: { rows: [], stale: true },
        mode: "demo",
      });
      if (state.authenticated && !state.configured)
        showNotice(
          "Vul de Home Assistant-koppeling in de serverconfiguratie in.",
        );
    }
  } catch (e) {
    showNotice(e.message);
    $("#mode").textContent = "Verbinding verbroken";
    $("#flow-status").textContent = "OFFLINE";
    $("#side-status").textContent = "Niet bereikbaar";
    document
      .querySelectorAll(".flow-lines path")
      .forEach((p) => p.classList.remove("flow-active"));
    if (!state.authenticated) {
      render(demo);
      renderDetails({
        values: demo,
        finance: {},
        planning: { rows: [], stale: true },
        mode: "demo",
      });
    }
  } finally {
    busy = false;
    $("#refresh").disabled = false;
  }
}
$("#refresh").addEventListener("click", async () => {
  await refresh();
  await loadChart();
});
$("#chart-role").addEventListener("change", loadChart);
$("#login-button").addEventListener("click", async () => {
  if (state.authenticated) {
    disconnectLive();
    await api("logout", {});
    state.authenticated = false;
    entities = [];
    await refresh();
    fields();
    loadChart();
    return;
  }
  if (!state.loginRequired) {
    showNotice(
      "Stel eerst DASHBOARD_PASSWORD in het .env-bestand of dashboard_password in de appconfiguratie in.",
    );
    view("settings");
    return;
  }
  $("#login-dialog").showModal();
});
$(".close").addEventListener("click", () => $("#login-dialog").close());
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("[type=submit]");
  button.disabled = true;
  try {
    await api("login", { password: new FormData(e.target).get("password") });
    e.target.reset();
    $("#login-error").textContent = "";
    $("#login-dialog").close();
    await refresh();
    await loadEntities();
    await loadChart();
  } catch (err) {
    $("#login-error").textContent = err.message;
    showNotice(err.message);
  } finally {
    button.disabled = false;
  }
});
$("#connect").addEventListener("click", async () => {
  try {
    await loadEntities();
    showNotice(
      `${entities.length} sensoren gevonden. Kies hieronder jouw energiesensoren.`,
    );
  } catch (e) {
    showNotice(e.message);
  }
});
$("#mapping-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!entities.length) {
    $("#mapping-message").textContent =
      "Laad eerst de sensoren via de verbindingstest.";
    return;
  }
  const values = Object.fromEntries(new FormData(e.target));
  values.gridInvert = $("[name=gridInvert]").checked;
  values.batteryInvert = $("[name=batteryInvert]").checked;
  try {
    await api("mapping", values);
    $("#mapping-message").textContent = "Sensorkoppeling opgeslagen.";
    await refresh();
    await loadChart();
  } catch (err) {
    $("#mapping-message").textContent = err.message;
  }
});
function setReducedEffects(reduced) {
  document.body.classList.toggle("reduced", reduced);
  $("#reduce-effects").checked = reduced;
  $("#toolbar-effects").setAttribute("aria-pressed", String(reduced));
  try {
    localStorage.setItem("ems-reduced", String(reduced));
  } catch {}
}
try {
  setReducedEffects(localStorage.getItem("ems-reduced") === "true");
} catch {}
$("#reduce-effects").addEventListener("change", (e) => {
  setReducedEffects(e.target.checked);
});
$("#toolbar-effects").addEventListener("click", () => {
  setReducedEffects(!$("#reduce-effects").checked);
});
fields();
render(demo);
await refresh();
if (state.authenticated) {
  try {
    await loadEntities();
  } catch (e) {
    showNotice(e.message);
  }
}
await loadChart();
// Poll only as a recovery path when the authenticated push stream is unavailable.
setInterval(() => {
  if (!document.hidden && !liveConnected) void refresh();
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    void refresh();
    void loadChart();
  }
});
