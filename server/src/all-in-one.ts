// Runs the gateway, processor and API in one process with the in-memory bus.
// Handy for a quick demo without Kafka: you only need Postgres and an MQTT broker.
//
//   npm run all-in-one

import mqtt from "mqtt";

import { connectLiveUpdates, createApp, LiveHub } from "./api";
import { MemoryBus } from "./bus/memory";
import { config, topics } from "./config";
import * as db from "./db";
import { startGateway } from "./gateway";
import { startProcessor } from "./processor";

async function main(): Promise<void> {
  config.bus = "memory"; // reported by /api/health
  await db.migrate();
  const machines = await db.loadMachines();
  const bus = new MemoryBus();

  const hub = new LiveHub();
  await connectLiveUpdates(bus, hub);
  const { checkOffline } = await startProcessor(bus, machines);
  setInterval(() => checkOffline().catch(console.error), 5_000);

  const client = mqtt.connect(config.mqttUrl, { clientId: `all-in-one-${process.pid}` });
  client.on("connect", () => console.log(`[all-in-one] MQTT ${config.mqttUrl} connected (in-memory bus, no Kafka)`));
  startGateway(client, bus, new Set(machines.keys()));

  const app = createApp(hub, (m) => bus.publish(topics.alerts, m.alert.machineId, m));
  app.listen(config.apiPort, () => console.log(`[all-in-one] API http://localhost:${config.apiPort}`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
