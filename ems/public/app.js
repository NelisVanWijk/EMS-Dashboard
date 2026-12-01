const $ = (s) => document.querySelector(s);
const labels = {
  solar: "Zonne-energie",
  home: "Verbruik thuis",
  grid: "Netvermogen",
  battery: "Batterijvermogen",
  soc: "Batterijniveau",
  solarToday: "Opwek vandaag",
  importToday: "Netafname vandaag",
  exportToday: "Teruglevering vandaag",
  price: "Actueel tarief",
  ev: "Leaf laadvermogen",
  evSoc: "Leaf batterijniveau",
};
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
        stroke: "#53658022",
        "stroke-dasharray": "4 6",
      }),
    );
    const label = svg("text", {
      x: 0,
      y: y(value) - 5,
      fill: "#596272",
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
      stroke: "#2478cf",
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
    chart(
      rows
        .map((p) => ({ time: Date.parse(p.time), value: p.value }))
        .filter((p) => Number.isFinite(p.time)),
    );
  } catch (e) {
    if (generation !== chartGeneration) return;
    chart([]);
    $("#chart-empty").textContent = e.message;
  }
}
function fields() {
  const wrap = $("#sensor-fields");
  wrap.replaceChildren();
  for (const [role, label] of Object.entries(labels)) {
    const l = document.createElement("label");
    l.textContent = label;
    const select = document.createElement("select");
    select.name = role;
    select.append(new Option("Niet gekoppeld", ""));
    const accepted = ["soc", "evSoc"].includes(role)
      ? ["%"]
      : role === "price"
        ? ["EUR/kWh", "€/kWh"]
        : role.endsWith("Today")
          ? ["kWh", "Wh"]
          : ["kW", "W"];
    for (const e of entities.filter((e) => accepted.includes(e.unit)))
      select.append(new Option(`${e.name} · ${e.unit} (${e.id})`, e.id));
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
    wrap.append(l);
  }
  for (const k of ["gridInvert", "batteryInvert"])
    $(`[name=${k}]`).checked = !!state.mapping[k];
}
async function loadEntities() {
  entities = await api("entities");
  fields();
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
      render(result.values, true, result.updatedAt);
      showNotice("");
    } else {
      render(demo);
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
setInterval(() => {
  if (!document.hidden) refresh();
}, 15000);
setInterval(() => {
  if (!document.hidden) loadChart();
}, 300000);
