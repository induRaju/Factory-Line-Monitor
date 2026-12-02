import { config } from "../config";
import type { Bus } from "./index";
import { KafkaBus } from "./kafka";
import { MemoryBus } from "./memory";

export async function createBus(clientId: string): Promise<Bus> {
  if (config.bus === "memory") return new MemoryBus();
  const bus = new KafkaBus(config.kafkaBrokers, clientId);
  await bus.ensureTopics();
  return bus;
}
