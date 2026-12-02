import { test } from "node:test";
import assert from "node:assert/strict";
import { midnight, counterDelta, financials, forecast } from "../energy.mjs";
import { readValue } from "../public/catalog.js";
import { HomeAssistantStream } from "../realtime.mjs";

test("daggrens gebruikt Amsterdam, inclusief zomer- en wintertijdwisseling", () => {
  assert.equal(
    midnight(new Date("2026-12-01T10:00:00Z")),
    "2026-11-30T23:00:00.000Z",
  );
  assert.equal(
    midnight(new Date("2026-07-01T10:00:00Z")),
    "2026-06-30T22:00:00.000Z",
  );
  assert.equal(
    midnight(new Date("2026-03-29T10:00:00Z")),
    "2026-03-28T23:00:00.000Z",
  );
  assert.equal(
    midnight(new Date("2026-10-25T10:00:00Z")),
    "2026-10-24T22:00:00.000Z",
  );
});
test("P1 dagverbruik gebruikt beginstand en kan tellerreset verwerken", () => {
  const start = "2026-11-30T23:00:00Z";
  const rows = [
    { state: "12000", last_changed: start },
    { state: "12003" },
    { state: "0" },
    { state: "2" },
  ];
  const current = { state: "3", attributes: { unit_of_measurement: "kWh" } };
  assert.equal(counterDelta(rows, current, "gridImportTotal", start), 6);
  assert.equal(counterDelta([], current, "gridImportTotal", start), null);
  assert.equal(
    counterDelta(
      [{ state: "12000", last_changed: "2026-12-01T08:00:00Z" }],
      current,
      "gridImportTotal",
      start,
    ),
    null,
  );
});
test("financieel: vergoeding aftrekken en ontbrekende kosten niet verbergen", () => {
  assert.deepEqual(
    financials({
      costImportDay: 5,
      costExportDay: 2,
      gasCostDay: 4,
      costImportMonth: 50,
      costExportMonth: 70,
      gasCostMonth: 12,
    }),
    { netDay: 3, netMonth: -20, totalDay: 7, totalMonth: -8 },
  );
  assert.equal(financials({ costImportDay: 5 }).netDay, null);
  assert.equal(
    readValue(
      { state: "1.24", attributes: { unit_of_measurement: "EUR" } },
      "gasCostDay",
    ),
    1.24,
  );
  assert.equal(
    readValue({ state: "1.24", attributes: {} }, "gasCostDay"),
    null,
  );
  assert.equal(readValue({ state: "unknown" }, "emsActive"), null);
});
test("EMHASS: normaliseert W, houdt ontbrekende kwartieren leeg en signaleert oud schema", () => {
  const id = "sensor.plan",
    now = Date.parse("2026-12-01T10:00:00Z");
  const states = new Map([
    [
      id,
      {
        last_updated: "2026-12-01T09:00:00Z",
        attributes: {
          unit_of_measurement: "W",
          battery_scheduled_power: [
            { date: "2026-12-01T10:00:00Z", plan: "-1500" },
            { date: "2026-12-01T10:15:00Z", plan: "unknown" },
          ],
        },
      },
    ],
  ]);
  const result = forecast(states, { forecastBattery: id }, now);
  assert.equal(result.stale, true);
  assert.equal(result.rows[0].forecastBattery, -1.5);
  assert.equal(result.rows[1].forecastBattery, null);
  assert.equal(result.rows[0].forecastPv, undefined);
});
test("WebSocket abonneert, buffert wijzigingen tijdens snapshot en pusht status direct", () => {
  let socket;
  const sent = [],
    changes = [];
  class Socket {
    constructor() {
      socket = this;
    }
    send(message) {
      sent.push(JSON.parse(message));
    }
    close() {
      this.onclose?.();
    }
  }
  const stream = new HomeAssistantStream({
    url: "ws://test",
    token: "test-token",
    Socket,
    onChange: (id) => changes.push(id),
  });
  stream.start();
  const receive = (data) => socket.onmessage({ data: JSON.stringify(data) });
  receive({ type: "auth_required" });
  assert.equal(sent[0].type, "auth");
  receive({ type: "auth_ok" });
  assert.equal(sent[1].event_type, "state_changed");
  receive({ type: "result", id: 1, success: true });
  assert.equal(sent[2].type, "get_states");
  receive({
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.pv",
        new_state: { entity_id: "sensor.pv", state: "200" },
      },
    },
  });
  receive({
    type: "result",
    id: 2,
    success: true,
    result: [{ entity_id: "sensor.pv", state: "100" }],
  });
  assert.equal(stream.ready, true);
  assert.equal(stream.states.get("sensor.pv").state, "200");
  receive({
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.pv",
        new_state: { entity_id: "sensor.pv", state: "350" },
      },
    },
  });
  assert.equal(stream.states.get("sensor.pv").state, "350");
  assert.deepEqual(changes, [null, "sensor.pv"]);
  stream.stop();
  assert.equal(stream.ready, false);
});
