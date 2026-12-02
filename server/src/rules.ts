// The rules engine: turns a stream of readings into alert events.
//
// Pure logic, no I/O, so it is easy to unit test. It keeps a little state per machine
// (recent readings, which alerts are open) because some rules look at a window of readings:
// one hot reading is noise, three in a row is a problem.

import type { AlertType, Machine, RuleEvent, Telemetry } from "./types";

export const TEMP_CONSECUTIVE = 3; // readings above the limit before alerting
export const VIBRATION_WINDOW = 10; // rolling average over this many readings
export const CRITICAL_TEMP_MARGIN_C = 10; // this far over the limit is critical, not a warning

type MachineState = {
  hotStreak: number;
  vibrations: number[];
  open: Set<AlertType>;
  lastSeenMs: number;
};

export class RulesEngine {
  private state = new Map<string, MachineState>();

  constructor(private machines: Map<string, Machine>) {}

  private stateFor(machineId: string): MachineState {
    let s = this.state.get(machineId);
    if (!s) {
      s = { hotStreak: 0, vibrations: [], open: new Set(), lastSeenMs: 0 };
      this.state.set(machineId, s);
    }
    return s;
  }

  /** Mark alerts already open in the database, so a restart doesn't raise duplicates. */
  restoreOpenAlerts(open: { machineId: string; type: AlertType }[]): void {
    for (const a of open) this.stateFor(a.machineId).open.add(a.type);
  }

  evaluate(t: Telemetry): RuleEvent[] {
    const machine = this.machines.get(t.machineId);
    if (!machine) return []; // unknown machines are rejected upstream; ignore defensively
    const s = this.stateFor(t.machineId);
    s.lastSeenMs = Date.parse(t.ts);
    const events: RuleEvent[] = [];

    const set = (type: AlertType, active: boolean, raise: () => RuleEvent) => {
      if (active && !s.open.has(type)) {
        s.open.add(type);
        events.push(raise());
      } else if (!active && s.open.has(type)) {
        s.open.delete(type);
        events.push({ kind: "cleared", machineId: t.machineId, type, ts: t.ts });
      }
    };

    // A machine that is reporting again is no longer offline.
    if (s.open.delete("OFFLINE")) {
      events.push({ kind: "cleared", machineId: t.machineId, type: "OFFLINE", ts: t.ts });
    }

    // Over temperature: N consecutive readings above the limit.
    s.hotStreak = t.temperatureC > machine.maxTemperatureC ? s.hotStreak + 1 : 0;
    set("OVER_TEMPERATURE", s.hotStreak >= TEMP_CONSECUTIVE, () => ({
      kind: "raised",
      machineId: t.machineId,
      type: "OVER_TEMPERATURE",
      severity: t.temperatureC >= machine.maxTemperatureC + CRITICAL_TEMP_MARGIN_C ? "critical" : "warning",
      message: `${machine.name} temperature ${t.temperatureC.toFixed(1)} °C is above the ${machine.maxTemperatureC} °C limit`,
      value: t.temperatureC,
      ts: t.ts,
    }));

    // High vibration: rolling average over a window, so single spikes don't alert.
    s.vibrations.push(t.vibrationMmS);
    if (s.vibrations.length > VIBRATION_WINDOW) s.vibrations.shift();
    const avg = s.vibrations.reduce((a, b) => a + b, 0) / s.vibrations.length;
    const windowFull = s.vibrations.length === VIBRATION_WINDOW;
    set("HIGH_VIBRATION", windowFull && avg > machine.maxVibrationMmS, () => ({
      kind: "raised",
      machineId: t.machineId,
      type: "HIGH_VIBRATION",
      severity: "warning",
      message: `${machine.name} average vibration ${avg.toFixed(1)} mm/s is above the ${machine.maxVibrationMmS} mm/s limit`,
      value: Number(avg.toFixed(2)),
      ts: t.ts,
    }));

    // Fault state reported by the machine's own controller.
    set("MACHINE_FAULT", t.state === "fault", () => ({
      kind: "raised",
      machineId: t.machineId,
      type: "MACHINE_FAULT",
      severity: "critical",
      message: `${machine.name} reported a fault`,
      value: null,
      ts: t.ts,
    }));

    return events;
  }

  /** Called on a timer: machines silent for too long are raised as offline. */
  checkOffline(nowMs: number, offlineAfterMs: number): RuleEvent[] {
    const events: RuleEvent[] = [];
    for (const [machineId, s] of this.state) {
      const machine = this.machines.get(machineId);
      if (!machine || s.lastSeenMs === 0 || s.open.has("OFFLINE")) continue;
      if (nowMs - s.lastSeenMs > offlineAfterMs) {
        s.open.add("OFFLINE");
        events.push({
          kind: "raised",
          machineId,
          type: "OFFLINE",
          severity: "critical",
          message: `${machine.name} has not reported for ${Math.round((nowMs - s.lastSeenMs) / 1000)} s`,
          value: null,
          ts: new Date(nowMs).toISOString(),
        });
      }
    }
    return events;
  }
}
