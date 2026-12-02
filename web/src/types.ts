// Mirrors the server's API shapes (server/src/types.ts and db.ts).

export type MachineState = "running" | "idle" | "fault";

export type Telemetry = {
  machineId: string;
  ts: string;
  temperatureC: number;
  vibrationMmS: number;
  spindleRpm: number;
  partsCount: number;
  state: MachineState;
};

export type MachineSummary = {
  id: string;
  name: string;
  type: string;
  line: string;
  maxTemperatureC: number;
  maxVibrationMmS: number;
  latest: Omit<Telemetry, "machineId"> | null;
  openAlerts: number;
  partsLastHour: number;
};

export type AlertType = "OVER_TEMPERATURE" | "HIGH_VIBRATION" | "MACHINE_FAULT" | "OFFLINE";

export type Alert = {
  id: number;
  machineId: string;
  type: AlertType;
  severity: "warning" | "critical";
  message: string;
  value: number | null;
  raisedAt: string;
  clearedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
};

export type AlertMessage = { event: "raised" | "cleared" | "acknowledged"; alert: Alert };

export type HistoryPoint = { ts: string; temperatureC: number; vibrationMmS: number };

export type Health = "critical" | "warning" | "ok" | "no-data";
