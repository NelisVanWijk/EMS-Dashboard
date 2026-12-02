import { readValue } from "./public/catalog.js";
export function midnight(now = new Date(), timeZone = "Europe/Amsterdam") {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const p = Object.fromEntries(dateParts.map((x) => [x.type, x.value]));
  const target = Date.UTC(+p.year, +p.month - 1, +p.day);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(new Date(guess))
        .map((x) => [x.type, x.value]),
    );
    guess +=
      target -
      Date.UTC(
        +parts.year,
        +parts.month - 1,
        +parts.day,
        +parts.hour,
        +parts.minute,
        +parts.second,
      );
  }
  return new Date(guess).toISOString();
}
export function counterDelta(rows, current, role, start) {
  if (!rows.length) return null;
  // HA returns the state at the window boundary first. Without it, do not claim a full day.
  if (
    Date.parse(rows[0].last_changed || rows[0].last_updated) >
    Date.parse(start) + 60000
  )
    return null;
  let previous = readValue(
      { ...rows[0], attributes: current?.attributes },
      role,
    ),
    total = 0;
  if (previous === null) return null;
  for (const row of [...rows.slice(1), current]) {
    const value = readValue({ ...row, attributes: current?.attributes }, role);
    if (value === null) return null;
    total += value >= previous ? value - previous : value;
    previous = value;
  }
  return Math.round(total * 10000) / 10000;
}
export function financials(values) {
  const subtract = (a, b) => (a == null || b == null ? null : a - b);
  const add = (a, b) => (a == null || b == null ? null : a + b);
  const netDay = subtract(values.costImportDay, values.costExportDay);
  const netMonth = subtract(values.costImportMonth, values.costExportMonth);
  return {
    netDay,
    netMonth,
    totalDay: add(netDay, values.gasCostDay),
    totalMonth: add(netMonth, values.gasCostMonth),
  };
}
export function forecast(states, mapping, now = Date.now()) {
  const specs = [
    ["forecastBattery", "battery_scheduled_power"],
    ["forecastEv", "deferrables_schedule"],
    ["forecastPv", "forecasts"],
    ["forecastGrid", "forecasts"],
    ["forecastPrice", "unit_load_cost_forecasts"],
  ];
  const times = new Map();
  let updated = null;
  for (const [role, attribute] of specs) {
    const state = states.get(mapping[role]);
    const timestamp = Date.parse(state?.last_updated);
    if (Number.isFinite(timestamp))
      updated = updated === null ? timestamp : Math.min(updated, timestamp);
    for (const entry of state?.attributes?.[attribute] || []) {
      const time = Date.parse(entry.date),
        raw = entry[mapping[role]?.slice(7)];
      if (
        !Number.isFinite(time) ||
        time < now - 900000 ||
        time > now + 34 * 3600000 ||
        raw == null
      )
        continue;
      const value = readValue(
        { state: String(raw), attributes: state.attributes },
        role,
      );
      if (!times.has(time))
        times.set(time, { time: new Date(time).toISOString() });
      times.get(time)[role] = value;
    }
  }
  return {
    rows: [...times.values()].sort((a, b) => a.time.localeCompare(b.time)),
    updatedAt: updated === null ? null : new Date(updated).toISOString(),
    stale: updated === null || now - updated > 35 * 60000,
  };
}
