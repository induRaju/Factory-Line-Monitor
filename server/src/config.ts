// All settings come from environment variables, with defaults that match docker-compose.yml.

const env = process.env;

export const config = {
  databaseUrl: env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/factory",
  mqttUrl: env.MQTT_URL ?? "mqtt://localhost:1883",
  kafkaBrokers: (env.KAFKA_BROKERS ?? "localhost:9092").split(","),
  // "kafka" runs each service as its own process. "memory" is for tests and the all-in-one dev mode.
  bus: (env.BUS ?? "kafka") as "kafka" | "memory",
  apiPort: Number(env.API_PORT ?? 4000),

  line: env.LINE_ID ?? "line1",
  simIntervalMs: Number(env.SIM_INTERVAL_MS ?? 1000),
  offlineAfterMs: Number(env.OFFLINE_AFTER_MS ?? 15000),
  telemetryRetentionHours: Number(env.TELEMETRY_RETENTION_HOURS ?? 24),
};

export const topics = {
  telemetry: "machine-telemetry",
  alerts: "machine-alerts",
};

// MQTT topic layout: factory/<line>/<machineId>/telemetry
export const mqttTelemetryTopic = (line: string, machineId: string) => `factory/${line}/${machineId}/telemetry`;
export const MQTT_SUBSCRIPTION = "factory/+/+/telemetry";
