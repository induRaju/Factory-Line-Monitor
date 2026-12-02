import { machineHealth, makeStore, selectLineSummary, selectOpenAlerts } from "../src/store";
import { acknowledgeAlert, alertReceived } from "../src/store/alertsSlice";
import { fetchMachines, SPARKLINE_POINTS, telemetryReceived } from "../src/store/machinesSlice";
import type { Alert, MachineSummary, Telemetry } from "../src/types";

const machine: MachineSummary = {
  id: "cnc-01",
  name: "CNC Mill 1",
  type: "cnc_mill",
  line: "line1",
  maxTemperatureC: 75,
  maxVibrationMmS: 7.1,
  latest: null,
  openAlerts: 0,
  partsLastHour: 40,
};

const alert = (overrides: Partial<Alert> = {}): Alert => ({
  id: 1,
  machineId: "cnc-01",
  type: "OVER_TEMPERATURE",
  severity: "warning",
  message: "hot",
  value: 80,
  raisedAt: "2026-12-01T10:00:00.000Z",
  clearedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  ...overrides,
});

const reading = (ts: string, temperatureC = 60): Telemetry => ({
  machineId: "cnc-01",
  ts,
  temperatureC,
  vibrationMmS: 3,
  spindleRpm: 9000,
  partsCount: 10,
  state: "running",
});

function storeWithMachine() {
  const store = makeStore();
  store.dispatch(fetchMachines.fulfilled([machine], "req", undefined));
  return store;
}

describe("machines slice", () => {
  it("updates the latest reading and keeps a bounded sparkline history", () => {
    const store = storeWithMachine();
    for (let i = 0; i < SPARKLINE_POINTS + 5; i++) {
      store.dispatch(telemetryReceived(reading(new Date(Date.UTC(2026, 11, 1, 10, 0, i)).toISOString(), 60 + i)));
    }
    const state = store.getState().machines;
    expect(state.byId["cnc-01"].latest?.temperatureC).toBe(60 + SPARKLINE_POINTS + 4);
    expect(state.recentTemps["cnc-01"]).toHaveLength(SPARKLINE_POINTS);
  });

  it("ignores readings older than the latest one", () => {
    const store = storeWithMachine();
    store.dispatch(telemetryReceived(reading("2026-12-01T10:00:05.000Z", 70)));
    store.dispatch(telemetryReceived(reading("2026-12-01T10:00:01.000Z", 50)));
    expect(store.getState().machines.byId["cnc-01"].latest?.temperatureC).toBe(70);
  });

  it("ignores readings for unknown machines", () => {
    const store = storeWithMachine();
    store.dispatch(telemetryReceived({ ...reading("2026-12-01T10:00:00.000Z"), machineId: "ghost" }));
    expect(store.getState().machines.byId.ghost).toBeUndefined();
  });
});

describe("alerts slice", () => {
  it("adds raised alerts, updates acknowledged ones, and removes cleared ones", () => {
    const store = makeStore();
    store.dispatch(alertReceived({ event: "raised", alert: alert() }));
    expect(selectOpenAlerts(store.getState())).toHaveLength(1);

    store.dispatch(alertReceived({ event: "acknowledged", alert: alert({ acknowledgedBy: "Indu" }) }));
    expect(selectOpenAlerts(store.getState())[0].acknowledgedBy).toBe("Indu");

    store.dispatch(alertReceived({ event: "cleared", alert: alert({ clearedAt: "2026-12-01T10:05:00.000Z" }) }));
    expect(selectOpenAlerts(store.getState())).toHaveLength(0);
  });

  it("sorts critical alerts first, then newest", () => {
    const store = makeStore();
    store.dispatch(alertReceived({ event: "raised", alert: alert({ id: 1, raisedAt: "2026-12-01T10:00:00Z" }) }));
    store.dispatch(alertReceived({ event: "raised", alert: alert({ id: 2, raisedAt: "2026-12-01T10:01:00Z" }) }));
    store.dispatch(alertReceived({ event: "raised", alert: alert({ id: 3, severity: "critical", raisedAt: "2026-12-01T09:00:00Z" }) }));
    expect(selectOpenAlerts(store.getState()).map((a) => a.id)).toEqual([3, 2, 1]);
  });

  it("tracks acknowledge requests and surfaces errors", () => {
    const store = makeStore();
    const arg = { id: 1, by: "Indu" };
    store.dispatch(acknowledgeAlert.pending("req", arg));
    expect(store.getState().alerts.ackPending[1]).toBe(true);
    store.dispatch(acknowledgeAlert.rejected(new Error("Alert not found or already acknowledged"), "req", arg));
    expect(store.getState().alerts.ackPending[1]).toBeUndefined();
    expect(store.getState().alerts.error).toMatch(/already acknowledged/);
  });
});

describe("health", () => {
  it("is driven by the worst open alert", () => {
    const withData = { ...machine, latest: { ...reading("2026-12-01T10:00:00Z") } };
    expect(machineHealth(machine)).toBe("no-data");
    expect(machineHealth(withData)).toBe("ok");
    expect(machineHealth(withData, [alert()])).toBe("warning");
    expect(machineHealth(withData, [alert(), alert({ id: 2, severity: "critical" })])).toBe("critical");
  });

  it("summarizes the line", () => {
    const store = storeWithMachine();
    store.dispatch(alertReceived({ event: "raised", alert: alert({ severity: "critical" }) }));
    expect(selectLineSummary(store.getState())).toEqual({
      counts: { critical: 1, warning: 0, ok: 0, "no-data": 0 },
      partsLastHour: 40,
    });
  });
});
