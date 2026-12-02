// Edge gateway: subscribes to machine telemetry over MQTT and forwards valid readings to
// Kafka. MQTT is how devices on the factory floor talk; Kafka is how the backend scales,
// buffers and replays. Bad payloads are dropped here so nothing downstream has to guess.

import mqtt from "mqtt";

import { createBus } from "./bus/create";
import type { Publisher } from "./bus/index";
import { config, MQTT_SUBSCRIPTION, topics } from "./config";
import { TelemetrySchema, type Telemetry } from "./types";

export type ParseResult = { ok: true; reading: Telemetry } | { ok: false; error: string };

/** Validate one MQTT message. The machine id in the topic must match the payload. */
export function parseTelemetry(mqttTopic: string, payload: Buffer | string): ParseResult {
  const topicMachineId = mqttTopic.split("/")[2];
  let json: unknown;
  try {
    json = JSON.parse(payload.toString());
  } catch {
    return { ok: false, error: "payload is not JSON" };
  }
  const parsed = TelemetrySchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue.path.join(".") || "payload"}: ${issue.message}` };
  }
  if (parsed.data.machineId !== topicMachineId) {
    return { ok: false, error: `topic machine "${topicMachineId}" does not match payload "${parsed.data.machineId}"` };
  }
  return { ok: true, reading: parsed.data };
}

export function startGateway(client: mqtt.MqttClient, bus: Publisher, knownMachines: Set<string>) {
  const stats = { forwarded: 0, rejected: 0 };
  client.subscribe(MQTT_SUBSCRIPTION, { qos: 1 });
  client.on("message", async (mqttTopic, payload) => {
    const result = parseTelemetry(mqttTopic, payload);
    if (!result.ok || !knownMachines.has(result.reading.machineId)) {
      stats.rejected++;
      console.warn(`[gateway] rejected ${mqttTopic}: ${result.ok ? "unknown machine" : result.error}`);
      return;
    }
    // Key = machine id: all readings from one machine go to one partition, in order.
    await bus.publish(topics.telemetry, result.reading.machineId, result.reading);
    stats.forwarded++;
  });
  return stats;
}

async function main(): Promise<void> {
  const { loadMachines } = await import("./db");
  const machines = await loadMachines();
  const bus = await createBus("gateway");
  const client = mqtt.connect(config.mqttUrl, { clientId: `gateway-${process.pid}` });
  client.on("connect", () => console.log(`[gateway] MQTT ${config.mqttUrl} -> ${config.bus} topic ${topics.telemetry}`));
  const stats = startGateway(client, bus, new Set(machines.keys()));
  setInterval(() => console.log(`[gateway] forwarded=${stats.forwarded} rejected=${stats.rejected}`), 30_000);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
