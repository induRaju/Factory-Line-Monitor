import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Pool } from "pg";

import { config } from "./config";
import type { Alert, AlertType, Machine, RuleEvent, Telemetry } from "./types";

export const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });

export async function migrate(): Promise<void> {
  await pool.query(readFileSync(join(__dirname, "..", "sql", "schema.sql"), "utf8"));
}

const ALERT_COLUMNS = `id, machine_id AS "machineId", type, severity, message, value,
  raised_at AS "raisedAt", cleared_at AS "clearedAt",
  acknowledged_at AS "acknowledgedAt", acknowledged_by AS "acknowledgedBy"`;

export async function loadMachines(): Promise<Map<string, Machine>> {
  const { rows } = await pool.query<Machine>(
    `SELECT id, name, type, line, max_temperature_c AS "maxTemperatureC",
            max_vibration_mm_s AS "maxVibrationMmS"
     FROM machines ORDER BY id`,
  );
  return new Map(rows.map((m) => [m.id, m]));
}

/** Returns false if this exact reading was already stored (a replayed message). */
export async function insertTelemetry(t: Telemetry): Promise<boolean> {
  const result = await pool.query(
    `INSERT INTO telemetry (machine_id, ts, temperature_c, vibration_mm_s, spindle_rpm, parts_count, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (machine_id, ts) DO NOTHING`,
    [t.machineId, t.ts, t.temperatureC, t.vibrationMmS, t.spindleRpm, t.partsCount, t.state],
  );
  return result.rowCount === 1;
}

/** Store a rule event. Returns the changed alert, or null if nothing changed (duplicate). */
export async function applyRuleEvent(event: RuleEvent): Promise<Alert | null> {
  if (event.kind === "raised") {
    const { rows } = await pool.query<Alert>(
      `INSERT INTO alerts (machine_id, type, severity, message, value, raised_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (machine_id, type) WHERE cleared_at IS NULL DO NOTHING
       RETURNING ${ALERT_COLUMNS}`,
      [event.machineId, event.type, event.severity, event.message, event.value, event.ts],
    );
    return rows[0] ?? null;
  }
  const { rows } = await pool.query<Alert>(
    `UPDATE alerts SET cleared_at = $3
     WHERE machine_id = $1 AND type = $2 AND cleared_at IS NULL
     RETURNING ${ALERT_COLUMNS}`,
    [event.machineId, event.type, event.ts],
  );
  return rows[0] ?? null;
}

export async function openAlertKeys(): Promise<{ machineId: string; type: AlertType }[]> {
  const { rows } = await pool.query(`SELECT machine_id AS "machineId", type FROM alerts WHERE cleared_at IS NULL`);
  return rows;
}

export async function listAlerts(status: "open" | "all", limit = 100): Promise<Alert[]> {
  const where = status === "open" ? "WHERE cleared_at IS NULL" : "";
  const { rows } = await pool.query<Alert>(
    `SELECT ${ALERT_COLUMNS} FROM alerts ${where} ORDER BY raised_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function acknowledgeAlert(id: number, by: string): Promise<Alert | null> {
  const { rows } = await pool.query<Alert>(
    `UPDATE alerts SET acknowledged_at = now(), acknowledged_by = $2
     WHERE id = $1 AND acknowledged_at IS NULL
     RETURNING ${ALERT_COLUMNS}`,
    [id, by],
  );
  return rows[0] ?? null;
}

export type MachineSummary = Machine & {
  latest: Omit<Telemetry, "machineId"> | null;
  openAlerts: number;
  partsLastHour: number;
};

/** Every machine with its latest reading, open alert count and output over the last hour. */
export async function machineSummaries(): Promise<MachineSummary[]> {
  const { rows } = await pool.query(
    `SELECT m.id, m.name, m.type, m.line,
            m.max_temperature_c AS "maxTemperatureC", m.max_vibration_mm_s AS "maxVibrationMmS",
            latest.ts, latest.temperature_c, latest.vibration_mm_s, latest.spindle_rpm,
            latest.parts_count, latest.state,
            COALESCE(a.open_alerts, 0)::int AS "openAlerts",
            COALESCE(p.parts_last_hour, 0)::int AS "partsLastHour"
     FROM machines m
     LEFT JOIN LATERAL (
       SELECT * FROM telemetry t WHERE t.machine_id = m.id ORDER BY ts DESC LIMIT 1
     ) latest ON true
     LEFT JOIN (
       SELECT machine_id, count(*) AS open_alerts FROM alerts WHERE cleared_at IS NULL GROUP BY machine_id
     ) a ON a.machine_id = m.id
     LEFT JOIN (
       SELECT machine_id, max(parts_count) - min(parts_count) AS parts_last_hour
       FROM telemetry WHERE ts > now() - interval '1 hour' GROUP BY machine_id
     ) p ON p.machine_id = m.id
     ORDER BY m.id`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    line: r.line,
    maxTemperatureC: r.maxTemperatureC,
    maxVibrationMmS: r.maxVibrationMmS,
    openAlerts: r.openAlerts,
    partsLastHour: r.partsLastHour,
    latest: r.ts
      ? {
          ts: r.ts.toISOString(),
          temperatureC: r.temperature_c,
          vibrationMmS: r.vibration_mm_s,
          spindleRpm: r.spindle_rpm,
          partsCount: r.parts_count,
          state: r.state,
        }
      : null,
  }));
}

export type HistoryPoint = { ts: string; temperatureC: number; vibrationMmS: number };

/**
 * Readings for a chart. Long ranges are averaged into time buckets with date_bin, so the
 * response stays around 300 points whether the range is 5 minutes or 6 hours.
 */
export async function telemetryHistory(machineId: string, minutes: number): Promise<HistoryPoint[]> {
  const bucketSeconds = Math.max(1, Math.ceil((minutes * 60) / 300));
  const { rows } = await pool.query(
    `SELECT date_bin(make_interval(secs => $3), ts, TIMESTAMPTZ '2000-01-01') AS bucket,
            avg(temperature_c) AS temperature_c, avg(vibration_mm_s) AS vibration_mm_s
     FROM telemetry
     WHERE machine_id = $1 AND ts > now() - make_interval(mins => $2)
     GROUP BY bucket ORDER BY bucket`,
    [machineId, minutes, bucketSeconds],
  );
  return rows.map((r) => ({
    ts: r.bucket.toISOString(),
    temperatureC: Number(Number(r.temperature_c).toFixed(2)),
    vibrationMmS: Number(Number(r.vibration_mm_s).toFixed(2)),
  }));
}

export async function deleteTelemetryOlderThan(hours: number): Promise<number> {
  const result = await pool.query(`DELETE FROM telemetry WHERE ts < now() - make_interval(hours => $1)`, [hours]);
  return result.rowCount ?? 0;
}
