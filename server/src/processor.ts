// Stream processor: consumes telemetry from Kafka, stores it, runs the rules engine, and
// publishes alert changes back to Kafka for the API to push to dashboards.
//
// Run several copies with the same group id and Kafka splits the partitions between them.
// Because readings are keyed by machine id, each machine's readings always reach the same
// copy, so its in-memory rule state stays correct.

import type { Bus } from "./bus/index";
import { config, topics } from "./config";
import * as db from "./db";
import { RulesEngine } from "./rules";
import { TelemetrySchema, type AlertMessage, type Machine, type RuleEvent } from "./types";

export const PROCESSOR_GROUP = "telemetry-processor";

export async function startProcessor(bus: Bus, machines: Map<string, Machine>) {
  const engine = new RulesEngine(machines);
  engine.restoreOpenAlerts(await db.openAlertKeys());
  const stats = { processed: 0, duplicates: 0, invalid: 0, alertsRaised: 0 };

  async function handleEvents(events: RuleEvent[]) {
    for (const event of events) {
      const alert = await db.applyRuleEvent(event);
      if (!alert) continue; // already open / already cleared
      if (event.kind === "raised") stats.alertsRaised++;
      const message: AlertMessage = { event: event.kind, alert };
      await bus.publish(topics.alerts, alert.machineId, message);
    }
  }

  await bus.subscribe(PROCESSOR_GROUP, [topics.telemetry], async ({ value }) => {
    const parsed = TelemetrySchema.safeParse(JSON.parse(value));
    if (!parsed.success) {
      stats.invalid++;
      return;
    }
    // A replayed message is already stored. Skip the rules too, so it can't double-count.
    if (!(await db.insertTelemetry(parsed.data))) {
      stats.duplicates++;
      return;
    }
    stats.processed++;
    await handleEvents(engine.evaluate(parsed.data));
  });

  const checkOffline = (nowMs = Date.now()) => handleEvents(engine.checkOffline(nowMs, config.offlineAfterMs));

  return { stats, checkOffline };
}

async function main(): Promise<void> {
  const { createBus } = await import("./bus/create");
  await db.migrate();
  const machines = await db.loadMachines();
  const bus = await createBus("processor");
  const { stats, checkOffline } = await startProcessor(bus, machines);
  console.log(`[processor] consuming ${topics.telemetry} as group ${PROCESSOR_GROUP}`);

  setInterval(() => checkOffline().catch(console.error), 5_000);
  setInterval(async () => {
    const deleted = await db.deleteTelemetryOlderThan(config.telemetryRetentionHours);
    if (deleted) console.log(`[processor] retention: deleted ${deleted} old readings`);
  }, 10 * 60_000);
  setInterval(() => console.log(`[processor] ${JSON.stringify(stats)}`), 30_000);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
