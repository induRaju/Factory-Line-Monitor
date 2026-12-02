import { z } from "zod";

// One reading from one machine. Machines send these over MQTT about once a second.
export const TelemetrySchema = z.object({
  machineId: z.string().min(1).max(50),
  ts: z.string().datetime(),
  temperatureC: z.number().min(-50).max(500),
  vibrationMmS: z.number().min(0).max(200),
  spindleRpm: z.number().min(0).max(50_000),
  partsCount: z.number().int().min(0),
  state: z.enum(["running", "idle", "fault"]),
});
export type Telemetry = z.infer<typeof TelemetrySchema>;

export type Machine = {
  id: string;
  name: string;
  type: string;
  line: string;
  maxTemperatureC: number;
  maxVibrationMmS: number;
};

export type AlertType = "OVER_TEMPERATURE" | "HIGH_VIBRATION" | "MACHINE_FAULT" | "OFFLINE";
export type Severity = "warning" | "critical";

// What the rules engine decides: an alert starts, or a condition is back to normal.
export type RuleEvent =
  | { kind: "raised"; machineId: string; type: AlertType; severity: Severity; message: string; value: number | null; ts: string }
  | { kind: "cleared"; machineId: string; type: AlertType; ts: string };

export type Alert = {
  id: number;
  machineId: string;
  type: AlertType;
  severity: Severity;
  message: string;
  value: number | null;
  raisedAt: string;
  clearedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
};

// Messages on the alerts topic, consumed by the API to push live updates.
export type AlertMessage = { event: "raised" | "cleared" | "acknowledged"; alert: Alert };
