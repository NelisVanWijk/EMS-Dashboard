// Explicit roles keep units, settings and server validation consistent.
const definitions = [
  ["solar", "Zonne-energie", "power", "Energie"],
  ["home", "Verbruik thuis", "power", "Energie"],
  ["grid", "Netvermogen", "power", "Energie"],
  ["battery", "Batterijvermogen", "power", "Energie"],
  ["soc", "Batterijniveau", "percent", "Energie"],
  ["solarToday", "Opwek vandaag", "energy", "Energie"],
  ["importToday", "Netafname vandaag (optioneel)", "energy", "Energie"],
  ["exportToday", "Teruglevering vandaag (optioneel)", "energy", "Energie"],
  ["price", "Actueel stroomtarief", "price", "Energie"],
  ["gridImportTotal", "P1 cumulatieve afname", "energy", "Energie"],
  ["gridExportTotal", "P1 cumulatieve teruglevering", "energy", "Energie"],
  ["costImportDay", "Afnamekosten vandaag", "money", "Financiën"],
  ["costExportDay", "Terugleververgoeding vandaag", "money", "Financiën"],
  ["costImportMonth", "Afnamekosten deze maand", "money", "Financiën"],
  ["costExportMonth", "Terugleververgoeding deze maand", "money", "Financiën"],
  ["gasCostDay", "Gaskosten vandaag", "money", "Financiën"],
  ["gasCostMonth", "Gaskosten deze maand", "money", "Financiën"],
  ["gasDay", "Gasverbruik vandaag", "gas", "Financiën"],
  ["gasMonth", "Gasverbruik deze maand", "gas", "Financiën"],
  ["gasPrice", "Actueel gastarief", "gasPrice", "Financiën"],
  ["benefitDay", "Geschat EMS-voordeel vandaag", "money", "Financiën"],
  ["benefitMonth", "Geschat EMS-voordeel deze maand", "money", "Financiën"],
  ["stored", "Opgeslagen energie", "energy", "Accu’s"],
  ["chargedDay", "Accu’s geladen vandaag", "energy", "Accu’s"],
  ["dischargedDay", "Accu’s ontladen vandaag", "energy", "Accu’s"],
  ["batteryDiningSoc", "Eetkamer batterijniveau", "percent", "Accu’s"],
  ["batteryDiningPower", "Eetkamer vermogen", "power", "Accu’s"],
  ["batteryDiningStored", "Eetkamer opgeslagen", "energy", "Accu’s"],
  ["batteryDiningOnline", "Eetkamer verbinding", "boolean", "Accu’s"],
  ["batteryUpstairsSoc", "Boven batterijniveau", "percent", "Accu’s"],
  ["batteryUpstairsPower", "Boven vermogen", "power", "Accu’s"],
  ["batteryUpstairsStored", "Boven opgeslagen", "energy", "Accu’s"],
  ["batteryUpstairsOnline", "Boven verbinding", "boolean", "Accu’s"],
  ["batteryLivingSoc", "Woonkamer batterijniveau", "percent", "Accu’s"],
  ["batteryLivingPower", "Woonkamer vermogen", "power", "Accu’s"],
  ["batteryLivingStored", "Woonkamer opgeslagen", "energy", "Accu’s"],
  ["batteryLivingOnline", "Woonkamer verbinding", "boolean", "Accu’s"],
  ["ev", "Leaf laadvermogen", "power", "Auto"],
  ["evSoc", "Leaf batterijniveau", "percent", "Auto"],
  ["evPlugged", "Leaf ingeplugd", "boolean", "Auto"],
  ["evTarget", "Leaf actueel laaddoel", "percent", "Auto"],
  ["evTomorrow", "Leaf doel morgen", "percent", "Auto"],
  ["evDeadline", "Leaf deadline", "text", "Auto"],
  ["evMode", "Zaptec laadstatus", "text", "Auto"],
  ["evReminder", "Inpluggen nodig", "boolean", "Auto"],
  ["emsActive", "Energiebeheer actief", "boolean", "Planning"],
  ["gridCharging", "Netladen actief", "boolean", "Planning"],
  ["emergencyStop", "Netimport noodstop", "boolean", "Planning"],
  ["netTarget", "Netdoel", "power", "Planning"],
  ["minimumSoc", "Minimum batterijniveau", "percent", "Planning"],
  ["plannerDecision", "Plannerbesluit", "text", "Planning"],
  ["realtimeDecision", "Realtime regelbesluit", "text", "Planning"],
  ["scheduleToday", "Rooster vandaag", "text", "Planning"],
  ["scheduleTomorrow", "Rooster morgen", "text", "Planning"],
  ["optimization", "EMHASS optimalisatie", "text", "Planning"],
  ["forecastBattery", "EMHASS batterijprognose", "power", "Planning"],
  ["forecastEv", "EMHASS Leaf-prognose", "power", "Planning"],
  ["forecastPv", "EMHASS PV-prognose", "power", "Planning"],
  ["forecastGrid", "EMHASS netprognose", "power", "Planning"],
  ["forecastPrice", "EMHASS prijsprognose", "price", "Planning"],
  ["solarTomorrow", "Verwachte opwek morgen", "energy", "Planning"],
];
export const units = {
  power: ["W", "kW"],
  energy: ["Wh", "kWh"],
  percent: ["%"],
  money: ["EUR", "€"],
  gas: ["m³", "m3"],
  price: ["€/kWh", "EUR/kWh"],
  gasPrice: ["€/m³", "EUR/m³", "€/m3"],
  text: [],
  boolean: [],
};
export const catalog = Object.fromEntries(
  definitions.map(([key, label, type, section]) => [
    key,
    { label, type, section, units: units[type] },
  ]),
);
export function readValue(state, role) {
  const definition = catalog[role];
  if (
    !definition ||
    !state ||
    state.state == null ||
    ["", "unknown", "unavailable", "none"].includes(String(state.state).trim())
  )
    return null;
  if (definition.type === "text") return String(state.state);
  if (definition.type === "boolean")
    return state.state === "on" ? true : state.state === "off" ? false : null;
  const n = Number(state.state),
    unit = state.attributes?.unit_of_measurement;
  if (!Number.isFinite(n) || !definition.units.includes(unit)) return null;
  if (definition.type === "percent" && (n < 0 || n > 100)) return null;
  return ["W", "Wh"].includes(unit) ? n / 1000 : n;
}
