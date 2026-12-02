import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createApp, reading } from "../server.mjs";

test("normaliseert vermogen en energie; ontbrekende waarden worden geen nul", () => {
  assert.equal(
    reading(
      { state: "1234", attributes: { unit_of_measurement: "W" } },
      "solar",
    ),
    1.234,
  );
  assert.equal(
    reading({ state: "0", attributes: { unit_of_measurement: "kW" } }, "home"),
    0,
  );
  assert.equal(
    reading(
      { state: "2600", attributes: { unit_of_measurement: "Wh" } },
      "solarToday",
    ),
    2.6,
  );
  for (const state of ["unavailable", "unknown", "", "NaN"])
    assert.equal(
      reading({ state, attributes: { unit_of_measurement: "W" } }, "solar"),
      null,
    );
  assert.equal(
    reading(
      { state: "22", attributes: { unit_of_measurement: "kWh" } },
      "home",
    ),
    null,
  );
  assert.equal(
    reading(
      { state: "0.3", attributes: { unit_of_measurement: "€/kWh" } },
      "price",
    ),
    0.3,
  );
  assert.equal(
    reading({ state: "101", attributes: { unit_of_measurement: "%" } }, "soc"),
    null,
  );
});

test("live data, login, CSRF, mapping, historie en geheimhouding", async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "ems-test-"));
  const calls = [];
  const states = [
    {
      entity_id: "sensor.pv",
      state: "4200",
      attributes: { friendly_name: "Zon", unit_of_measurement: "W" },
    },
    {
      entity_id: "sensor.grid",
      state: "-1200",
      attributes: { unit_of_measurement: "W" },
    },
  ];
  const server = createApp({realtime:false,
    env: {
      HA_URL: "http://ha.test:8123",
      HA_TOKEN: "secret-ha-token",
      DASHBOARD_PASSWORD: "correct-test-password",
    },
    dataDir,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (url.includes("/history/"))
        return {
          ok: true,
          json: async () => [
            [
              { state: "1000", last_changed: "2026-12-01T10:00:00Z" },
              { state: "unavailable", last_changed: "2026-12-01T10:01:00Z" },
            ],
          ],
        };
      return {
        ok: true,
        json: async () =>
          url.endsWith("/states/sensor.pv") ? states[0] : states,
      };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let response = await fetch(base + "/api/dashboard");
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
  response = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  assert.equal(response.status, 403);
  const post = (route, body, cookie) =>
    fetch(base + route, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EMS-Request": "1",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  response = await post("/api/login", { password: "wrong" });
  assert.equal(response.status, 401);
  response = await post("/api/login", { password: "correct-test-password" });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  response = await post(
    "/api/mapping",
    { solar: "sensor.pv", grid: "sensor.grid", gridInvert: true },
    cookie,
  );
  assert.equal(response.status, 200);
  assert.equal(
    JSON.parse(await readFile(path.join(dataDir, "mapping.json"), "utf8"))
      .solar,
    "sensor.pv",
  );
  response = await fetch(base + "/api/dashboard", { headers: { cookie } });
  const data = await response.json();
  assert.equal(data.values.solar, 4.2);
  assert.equal(data.values.grid, 1.2);
  assert.equal(data.values.home, null);
  assert.ok(!JSON.stringify(data).includes("secret-ha-token"));
  assert.equal(
    calls[0].options.headers.Authorization,
    "Bearer secret-ha-token",
  );
  assert.equal(calls[0].options.redirect, "error");
  response = await fetch(base + "/api/history?role=solar", {
    headers: { cookie },
  });
  const rows = await response.json();
  assert.equal(rows[0].value, 1);
  assert.equal(rows[1].value, null);
  response = await post("/api/mapping", { solar: "../../etc/passwd" }, cookie);
  assert.equal(response.status, 400);
  response = await fetch(base + "/.env");
  assert.equal(response.status, 404);
  await post("/api/logout", {}, cookie);
  response = await fetch(base + "/api/entities", { headers: { cookie } });
  assert.equal(response.status, 401);
});

test("weigert live credentials zonder voldoende sterk dashboardwachtwoord", () => {
  assert.throws(
    () =>
      createApp({realtime:false, env: { HA_TOKEN: "token", DASHBOARD_PASSWORD: "short" } }),
    /minimaal 12/,
  );
});

test("verkeerde logins worden begrensd", async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "ems-rate-"));
  const server = createApp({realtime:false,
    env: { DASHBOARD_PASSWORD: "correct-test-password" },
    dataDir,
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await rm(dataDir, { recursive: true, force: true });
  });
  for (let i = 0; i < 6; i++) {
    const r = await fetch(
      `http://127.0.0.1:${server.address().port}/api/login`,
      {
        method: "POST",
        headers: { "X-EMS-Request": "1" },
        body: JSON.stringify({ password: "wrong" }),
      },
    );
    assert.equal(r.status, i === 5 ? 429 : 401);
  }
});
