// Simulates the machines on a production line, publishing readings over MQTT like a real
// PLC or IoT gateway would. Every so often a machine drifts into a fault so alerts fire.
//
//   npm run simulator            # publishes to MQTT_URL
//   FAULT_RATE=0 npm run simulator   # healthy machines only

import mqtt from "mqtt";

import { config, mqttTelemetryTopic } from "./config";
import type { Telemetry } from "./types";

type Profile = { id: string; tempC: number; vibration: number; rpm: number; partsPerMin: number };

export const PROFILES: Profile[] = [
  { id: "cnc-01", tempC: 58, vibration: 3.2, rpm: 9000, partsPerMin: 2 },
  { id: "cnc-02", tempC: 60, vibration: 3.6, rpm: 9500, partsPerMin: 2 },
  { id: "press-01", tempC: 48, vibration: 6.5, rpm: 0, partsPerMin: 12 },
  { id: "weld-01", tempC: 66, vibration: 1.8, rpm: 0, partsPerMin: 4 },
  { id: "paint-01", tempC: 32, vibration: 0.9, rpm: 0, partsPerMin: 3 },
  { id: "conv-01", tempC: 38, vibration: 2.1, rpm: 1450, partsPerMin: 0 },
];

type Fault = "overheat" | "vibration" | "fault" | "offline";
type MachineSim = { profile: Profile; parts: number; fault: Fault | null; faultTicks: number; drift: number };

const noise = (scale: number) => (Math.random() - 0.5) * 2 * scale;
const round = (n: number, digits = 2) => Number(n.toFixed(digits));

export function nextReading(m: MachineSim, intervalMs: number, now = new Date()): Telemetry | null {
  const p = m.profile;
  if (m.fault === "offline") return null;

  m.parts += (p.partsPerMin * intervalMs) / 60_000;
  let temp = p.tempC + noise(1.5);
  let vibration = p.vibration + noise(0.4);
  let state: Telemetry["state"] = "running";

  if (m.fault === "overheat") {
    m.drift = Math.min(m.drift + 2.5, 22); // temperature climbs each tick, then plateaus
    temp += m.drift;
  } else if (m.fault === "vibration") {
    vibration += 6 + noise(1); // e.g. a worn bearing
  } else if (m.fault === "fault") {
    state = "fault";
  }

  return {
    machineId: p.id,
    ts: now.toISOString(),
    temperatureC: round(temp),
    vibrationMmS: round(Math.max(0, vibration)),
    spindleRpm: round(p.rpm ? p.rpm + noise(50) : 0, 0),
    partsCount: Math.floor(m.parts),
    state,
  };
}

function maybeChangeFault(m: MachineSim, faultRate: number): void {
  if (m.fault) {
    if (--m.faultTicks <= 0) {
      m.fault = null; // maintenance fixed it
      m.drift = 0;
    }
    return;
  }
  if (Math.random() < faultRate) {
    const faults: Fault[] = ["overheat", "vibration", "fault", "offline"];
    m.fault = faults[Math.floor(Math.random() * faults.length)];
    m.faultTicks = 25 + Math.floor(Math.random() * 20);
  }
}

async function main(): Promise<void> {
  const faultRate = Number(process.env.FAULT_RATE ?? 0.004);
  const client = mqtt.connect(config.mqttUrl, { clientId: `simulator-${process.pid}` });
  await new Promise<void>((resolve, reject) => {
    client.once("connect", () => resolve());
    client.once("error", reject);
  });
  console.log(`[simulator] publishing ${PROFILES.length} machines to ${config.mqttUrl} every ${config.simIntervalMs} ms`);

  const sims: MachineSim[] = PROFILES.map((profile) => ({
    profile,
    parts: Math.floor(Math.random() * 500),
    fault: null,
    faultTicks: 0,
    drift: 0,
  }));

  setInterval(() => {
    for (const m of sims) {
      maybeChangeFault(m, faultRate);
      const reading = nextReading(m, config.simIntervalMs);
      if (reading) {
        // QoS 1: the broker acknowledges each message, so readings survive a brief network blip.
        client.publish(mqttTelemetryTopic(config.line, m.profile.id), JSON.stringify(reading), { qos: 1 });
      }
    }
  }, config.simIntervalMs);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
