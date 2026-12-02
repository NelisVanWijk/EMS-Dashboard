import http from "node:http";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
import { HomeAssistantStream } from "./realtime.mjs";
import { catalog, readValue } from "./public/catalog.js";
import { midnight, counterDelta, financials, forecast } from "./energy.mjs";
export const roles = Object.keys(catalog);
export const reading = readValue;
export function createApp({
  env = process.env,
  fetcher = fetch,
  realtime = true,
  dataDir = env.DATA_DIR || path.resolve("data"),
} = {}) {
  const options = existsSync("/data/options.json")
    ? JSON.parse(readFileSync("/data/options.json", "utf8"))
    : {};
  const password = env.DASHBOARD_PASSWORD || options.dashboard_password || "";
  const haUrl = (env.HA_URL || options.ha_url || "").replace(/\/$/, "");
  const token = env.HA_TOKEN || options.ha_token || env.SUPERVISOR_TOKEN || "";
  const base = haUrl
    ? haUrl + "/api"
    : env.SUPERVISOR_TOKEN
      ? "http://supervisor/core/api"
      : "";
  if (token && password.length < 12)
    throw new Error("Stel DASHBOARD_PASSWORD in met minimaal 12 tekens.");
  const sessions = new Map(),
    failures = new Map();
  let mapping = JSON.parse(
    readFileSync(path.join(root, "defaults.json"), "utf8"),
  );
  try {
    mapping = {
      ...mapping,
      ...JSON.parse(readFileSync(path.join(dataDir, "mapping.json"), "utf8")),
    };
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  let dayCache = { key: null, until: 0, values: {} };
  const equal = (a, b) =>
    timingSafeEqual(
      createHash("sha256").update(a).digest(),
      createHash("sha256").update(b).digest(),
    );
  const upstream = async (route) => {
    if (!base || !token)
      throw new Error(
        "Home Assistant is nog niet gekoppeld. Vul HA_URL en HA_TOKEN in.",
      );
    const r = await fetcher(base + route, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!r.ok)
      throw new Error(
        r.status === 401
          ? "Home Assistant weigert het token."
          : `Home Assistant geeft HTTP ${r.status}.`,
      );
    return r.json();
  };
  async function body(req) {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 32768) throw new Error("Verzoek te groot.");
    }
    return JSON.parse(raw || "{}");
  }
  let stream = null,
    pushTimer = null,
    pushing = false,
    pushAgain = false;
  const viewers = new Map();
  const broadcast = (name, data) => {
    for (const response of viewers.keys())
      response.write(
        "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n",
      );
  };
  async function dashboard() {
    const states = stream?.ready
        ? [...stream.states.values()]
        : await upstream("/states"),
      byId = new Map(states.map((s) => [s.entity_id, s]));
    const values = Object.fromEntries(
      roles.map((role) => [role, reading(byId.get(mapping[role]), role)]),
    );
    if (values.grid !== null && mapping.gridInvert) values.grid *= -1;
    if (values.battery !== null && mapping.batteryInvert) values.battery *= -1;
    const start = midnight(new Date(), env.HA_TIMEZONE || "Europe/Amsterdam");
    const dayKey = start + mapping.gridImportTotal + mapping.gridExportTotal;
    const dailyIssues = [];
    if (dayCache.key !== dayKey || dayCache.until < Date.now()) {
      const daily = {};
      await Promise.all(
        ["gridImportTotal", "gridExportTotal"].map(async (role) => {
          if (!mapping[role]) return;
          try {
            const rows = await upstream(
              "/history/period/" +
                start +
                "?filter_entity_id=" +
                encodeURIComponent(mapping[role]) +
                "&minimal_response&no_attributes",
            );
            daily[role] = counterDelta(
              rows[0] || [],
              byId.get(mapping[role]),
              role,
              start,
            );
          } catch {
            daily[role] = null;
          }
        }),
      );
      dayCache = {
        key: dayKey,
        until: Date.now() + 60000,
        values: daily,
        counts: Object.fromEntries(
          ["gridImportTotal", "gridExportTotal"].map((role) => [
            role,
            reading(byId.get(mapping[role]), role),
          ]),
        ),
      };
    }
    for (const [role, total] of [
      ["importToday", "gridImportTotal"],
      ["exportToday", "gridExportTotal"],
    ]) {
      if (!mapping[role]) {
        const current = reading(byId.get(mapping[total]), total),
          anchor = dayCache.counts?.[total],
          daily = dayCache.values[total];
        values[role] =
          daily == null || current == null || anchor == null
            ? null
            : daily + (current >= anchor ? current - anchor : current);
      }
      if (values[role] === null) dailyIssues.push(role);
    }
    const health = Object.fromEntries(
      roles
        .filter((role) => mapping[role])
        .map((role) => [
          role,
          {
            entity: mapping[role],
            available: values[role] !== null,
            lastUpdated: byId.get(mapping[role])?.last_updated || null,
          },
        ]),
    );
    return {
      values,
      finance: financials(values),
      planning: forecast(byId, mapping),
      health,
      dailyIssues,
      updatedAt: new Date().toISOString(),
      mode: "live",
      transport: stream?.ready ? "websocket" : "reconnecting",
    };
  }
  async function push() {
    if (pushing) {
      pushAgain = true;
      return;
    }
    if (!viewers.size) return;
    pushing = true;
    try {
      broadcast("dashboard", await dashboard());
    } catch {
      broadcast("connection", { connected: false });
    } finally {
      pushing = false;
      if (pushAgain) {
        pushAgain = false;
        schedulePush();
      }
    }
  }
  function schedulePush() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void push();
    }, 120);
    pushTimer.unref?.();
  }
  if (realtime && base && token) {
    const wsUrl = haUrl
      ? haUrl.replace(/^http/, "ws") + "/api/websocket"
      : "ws://supervisor/core/websocket";
    stream = new HomeAssistantStream({
      url: wsUrl,
      token,
      onStatus: (connected) => broadcast("connection", { connected }),
      onChange: (id) => {
        if (id === null || Object.values(mapping).includes(id)) schedulePush();
      },
    });
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
    );
    const json = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname === "/health") return json(200, { ok: true });
      if (url.pathname.startsWith("/api/")) {
        if (!["GET", "POST"].includes(req.method))
          return json(405, { error: "Methode niet toegestaan." });
        if (req.method === "POST" && req.headers["x-ems-request"] !== "1")
          return json(403, { error: "Ongeldig verzoek." });
        const now = Date.now();
        for (const [k, v] of sessions) if (v < now) sessions.delete(k);
        for (const [k, v] of failures) if (v.until < now) failures.delete(k);
        const sid = req.headers.cookie?.match(
          /(?:^|; )ems_session=([a-f0-9]+)/,
        )?.[1];
        const authenticated = sessions.has(sid);
        if (url.pathname === "/api/status")
          return json(200, {
            authenticated,
            loginRequired: !!password,
            configured: !!(base && token),
            mapping: authenticated ? mapping : {},
          });
        if (url.pathname === "/api/login" && req.method === "POST") {
          const ip = req.socket.remoteAddress,
            fail = failures.get(ip) || { count: 0, until: now + 60000 };
          if (fail.count >= 5)
            return json(429, { error: "Te veel pogingen. Wacht een minuut." });
          const b = await body(req);
          if (
            !password ||
            typeof b.password !== "string" ||
            !equal(b.password, password)
          ) {
            fail.count++;
            failures.set(ip, fail);
            return json(401, { error: "Onjuist wachtwoord." });
          }
          const id = randomBytes(32).toString("hex");
          sessions.set(id, now + 8 * 3600000);
          failures.delete(ip);
          res.setHeader(
            "Set-Cookie",
            `ems_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${env.COOKIE_SECURE === "true" ? "; Secure" : ""}`,
          );
          return json(200, { ok: true });
        }
        if (!authenticated)
          return json(401, { error: "Log in om Home Assistant te bekijken." });
        if (url.pathname === "/api/events" && req.method === "GET") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          });
          res.write("retry: 3000\n\n");
          viewers.set(res, sid);
          res.write(
            "event: connection\ndata: " +
              JSON.stringify({ connected: !!stream?.ready }) +
              "\n\n",
          );
          void dashboard()
            .then((data) => {
              if (!res.destroyed)
                res.write(
                  "event: dashboard\ndata: " + JSON.stringify(data) + "\n\n",
                );
            })
            .catch(() => {
              if (!res.destroyed)
                res.write('event: connection\ndata: {"connected":false}\n\n');
            });
          const heartbeat = setInterval(() => {
            if (!sessions.has(sid) || sessions.get(sid) < Date.now()) {
              res.end();
              return;
            }
            res.write(": heartbeat\n\n");
          }, 25000);
          heartbeat.unref?.();
          req.on("close", () => {
            clearInterval(heartbeat);
            viewers.delete(res);
          });
          return;
        }
        if (url.pathname === "/api/logout" && req.method === "POST") {
          sessions.delete(sid);
          for (const [response, session] of viewers)
            if (session === sid) response.end();
          res.setHeader(
            "Set-Cookie",
            "ems_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
          );
          return json(200, { ok: true });
        }
        if (url.pathname === "/api/entities" && req.method === "GET") {
          const states = await upstream("/states");
          return json(
            200,
            states
              .filter((s) =>
                /^(sensor|binary_sensor|input_boolean|input_number|input_datetime|input_text)\./.test(
                  s.entity_id,
                ),
              )
              .map((s) => ({
                id: s.entity_id,
                name: s.attributes.friendly_name || s.entity_id,
                unit: s.attributes.unit_of_measurement || "",
              })),
          );
        }
        if (url.pathname === "/api/mapping" && req.method === "POST") {
          const b = await body(req);
          const next = {};
          for (const role of roles) {
            const id = b[role] || "";
            if (
              typeof id !== "string" ||
              (id &&
                !/^(sensor|binary_sensor|input_boolean|input_number|input_datetime|input_text)\.[a-z0-9_]+$/.test(
                  id,
                ))
            )
              return json(400, { error: "Ongeldige sensor." });
            next[role] = id;
          }
          next.gridInvert = b.gridInvert === true;
          next.batteryInvert = b.batteryInvert === true;
          await mkdir(dataDir, { recursive: true });
          await writeFile(
            path.join(dataDir, "mapping.tmp"),
            JSON.stringify(next, null, 2),
            { mode: 0o600 },
          );
          await rename(
            path.join(dataDir, "mapping.tmp"),
            path.join(dataDir, "mapping.json"),
          );
          mapping = next;
          dayCache.until = 0;
          schedulePush();
          return json(200, { ok: true });
        }
        if (url.pathname === "/api/dashboard" && req.method === "GET") {
          return json(200, await dashboard());
        }
        if (url.pathname === "/api/history" && req.method === "GET") {
          const role = url.searchParams.get("role") || "solar";
          if (
            !["solar", "home", "grid", "battery", "ev"].includes(role) ||
            !mapping[role]
          )
            return json(200, []);
          const start = new Date(Date.now() - 24 * 3600000).toISOString();
          const rows = await upstream(
            `/history/period/${start}?filter_entity_id=${encodeURIComponent(mapping[role])}&minimal_response&no_attributes`,
          );
          const current = await upstream(
            "/states/" + encodeURIComponent(mapping[role]),
          );
          const sign =
            (role === "grid" && mapping.gridInvert) ||
            (role === "battery" && mapping.batteryInvert)
              ? -1
              : 1;
          return json(
            200,
            (rows[0] || []).map((row) => {
              const value = reading(
                { ...row, attributes: current.attributes },
                role,
              );
              return {
                time: row.last_changed || row.last_updated,
                value: value === null ? null : value * sign,
              };
            }),
          );
        }
        return json(404, { error: "Niet gevonden." });
      }
      const files = {
        "/": "index.html",
        "/index.html": "index.html",
        "/app.js": "app.js",
        "/style.css": "style.css",
        "/catalog.js": "catalog.js",
      };
      if (req.method !== "GET" || !files[url.pathname])
        return json(404, { error: "Niet gevonden." });
      const file = files[url.pathname];
      res.setHeader(
        "Content-Type",
        file.endsWith(".html")
          ? "text/html; charset=utf-8"
          : file.endsWith(".js")
            ? "text/javascript; charset=utf-8"
            : "text/css; charset=utf-8",
      );
      res.end(await readFile(path.join(root, "public", file)));
    } catch (e) {
      json(502, {
        error:
          e.name === "TimeoutError"
            ? "Home Assistant reageert niet op tijd."
            : e.message?.startsWith("Home Assistant")
              ? e.message
              : "Verzoek mislukt. Controleer de configuratie en verbinding.",
      });
    }
  });
  server.on("listening", () => stream?.start());
  server.on("close", () => {
    stream?.stop();
    clearTimeout(pushTimer);
    for (const res of viewers.keys()) res.end();
  });
  return server;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const server = createApp();
  server.listen(
    Number(process.env.PORT || 8099),
    process.env.HOST || "127.0.0.1",
    () =>
      console.log(
        `EMS Dashboard: http://${process.env.HOST || "127.0.0.1"}:${process.env.PORT || 8099}`,
      ),
  );
}
