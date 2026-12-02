// Runs against a real Kafka broker (docker compose, or the Kafka service in CI):
//   KAFKA_BROKERS=localhost:9092 npm run test:kafka

import { randomUUID } from "node:crypto";

import { KafkaBus } from "../src/bus/kafka";
import { topics } from "../src/config";

const brokers = (process.env.KAFKA_BROKERS ?? "localhost:9092").split(",");
jest.setTimeout(60_000);

async function waitFor(check: () => boolean, timeoutMs = 30_000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("Timed out waiting for messages");
    await new Promise((r) => setTimeout(r, 200));
  }
}

test("publishes and consumes keyed messages in order per key", async () => {
  const bus = new KafkaBus(brokers, `test-${randomUUID()}`);
  await bus.ensureTopics();
  const received: { key: string; n: number }[] = [];
  const runId = randomUUID();

  await bus.subscribe(`test-group-${runId}`, [topics.telemetry], async ({ key, value }) => {
    const body = JSON.parse(value);
    if (body.runId === runId) received.push({ key, n: body.n });
  });
  // Give the consumer group time to join before producing (fromBeginning is false).
  await new Promise((r) => setTimeout(r, 5_000));

  for (let n = 0; n < 5; n++) {
    await bus.publish(topics.telemetry, "cnc-01", { runId, n });
    await bus.publish(topics.telemetry, "press-01", { runId, n });
  }
  await waitFor(() => received.length === 10);
  await bus.close();

  for (const key of ["cnc-01", "press-01"]) {
    expect(received.filter((m) => m.key === key).map((m) => m.n)).toEqual([0, 1, 2, 3, 4]);
  }
});
