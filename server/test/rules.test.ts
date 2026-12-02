import { RulesEngine, TEMP_CONSECUTIVE, VIBRATION_WINDOW } from "../src/rules";
import type { Machine, Telemetry } from "../src/types";

const MILL: Machine = {
  id: "cnc-01",
  name: "CNC Mill 1",
  type: "cnc_mill",
  line: "line1",
  maxTemperatureC: 75,
  maxVibrationMmS: 7.1,
};

let clock = Date.parse("2026-12-01T10:00:00Z");
function reading(overrides: Partial<Telemetry> = {}): Telemetry {
  clock += 1000;
  return {
    machineId: "cnc-01",
    ts: new Date(clock).toISOString(),
    temperatureC: 60,
    vibrationMmS: 3,
    spindleRpm: 9000,
    partsCount: 100,
    state: "running",
    ...overrides,
  };
}

const newEngine = () => new RulesEngine(new Map([[MILL.id, MILL]]));

describe("over temperature", () => {
  it("ignores a single hot reading", () => {
    const engine = newEngine();
    expect(engine.evaluate(reading({ temperatureC: 90 }))).toEqual([]);
    expect(engine.evaluate(reading())).toEqual([]);
  });

  it(`raises after ${TEMP_CONSECUTIVE} consecutive hot readings, once`, () => {
    const engine = newEngine();
    engine.evaluate(reading({ temperatureC: 78 }));
    engine.evaluate(reading({ temperatureC: 78 }));
    const [event] = engine.evaluate(reading({ temperatureC: 79 }));
    expect(event).toMatchObject({ kind: "raised", type: "OVER_TEMPERATURE", severity: "warning", value: 79 });
    // Still hot: no duplicate alert.
    expect(engine.evaluate(reading({ temperatureC: 80 }))).toEqual([]);
  });

  it("is critical when far above the limit", () => {
    const engine = newEngine();
    for (let i = 0; i < TEMP_CONSECUTIVE - 1; i++) engine.evaluate(reading({ temperatureC: 90 }));
    expect(engine.evaluate(reading({ temperatureC: 90 }))[0]).toMatchObject({ severity: "critical" });
  });

  it("clears when the temperature is back under the limit", () => {
    const engine = newEngine();
    for (let i = 0; i < TEMP_CONSECUTIVE; i++) engine.evaluate(reading({ temperatureC: 80 }));
    expect(engine.evaluate(reading({ temperatureC: 70 }))).toEqual([
      expect.objectContaining({ kind: "cleared", type: "OVER_TEMPERATURE" }),
    ]);
  });
});

describe("vibration", () => {
  it("uses a rolling average, so one spike does not alert", () => {
    const engine = newEngine();
    for (let i = 0; i < VIBRATION_WINDOW - 1; i++) engine.evaluate(reading({ vibrationMmS: 3 }));
    expect(engine.evaluate(reading({ vibrationMmS: 30 }))).toEqual([]); // average 5.7
  });

  it("raises when the average over the window is above the limit", () => {
    const engine = newEngine();
    const events = Array.from({ length: VIBRATION_WINDOW }, () => engine.evaluate(reading({ vibrationMmS: 9 }))).flat();
    expect(events).toEqual([expect.objectContaining({ type: "HIGH_VIBRATION", value: 9 })]);
  });
});

describe("faults and offline", () => {
  it("raises and clears a reported fault", () => {
    const engine = newEngine();
    expect(engine.evaluate(reading({ state: "fault" }))[0]).toMatchObject({ type: "MACHINE_FAULT", severity: "critical" });
    expect(engine.evaluate(reading({ state: "running" }))[0]).toMatchObject({ kind: "cleared", type: "MACHINE_FAULT" });
  });

  it("raises offline after silence and clears when readings return", () => {
    const engine = newEngine();
    const last = reading();
    engine.evaluate(last);
    const lastMs = Date.parse(last.ts);
    expect(engine.checkOffline(lastMs + 10_000, 15_000)).toEqual([]);
    expect(engine.checkOffline(lastMs + 16_000, 15_000)[0]).toMatchObject({ type: "OFFLINE" });
    expect(engine.checkOffline(lastMs + 30_000, 15_000)).toEqual([]); // not raised twice
    expect(engine.evaluate(reading())[0]).toMatchObject({ kind: "cleared", type: "OFFLINE" });
  });

  it("does not re-raise alerts that were open before a restart", () => {
    const engine = newEngine();
    engine.restoreOpenAlerts([{ machineId: "cnc-01", type: "MACHINE_FAULT" }]);
    expect(engine.evaluate(reading({ state: "fault" }))).toEqual([]);
  });

  it("ignores unknown machines", () => {
    expect(newEngine().evaluate(reading({ machineId: "ghost-99", state: "fault" }))).toEqual([]);
  });
});
