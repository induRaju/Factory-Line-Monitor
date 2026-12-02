import type { Bus, Handler } from "./index";

type Group = { topics: Set<string>; handler: Handler; queue: Promise<void> };

/**
 * In-process bus with Kafka-like semantics: each consumer group gets every message on its
 * topics, in publish order. Like Kafka, publish() returns once the message is accepted, not
 * once it has been processed. Call drain() in tests to wait for processing to finish.
 */
export class MemoryBus implements Bus {
  private groups = new Map<string, Group>();

  async publish(topic: string, key: string, value: unknown): Promise<void> {
    const message = { topic, key, value: JSON.stringify(value) };
    for (const group of this.groups.values()) {
      if (!group.topics.has(topic)) continue;
      group.queue = group.queue
        .then(() => group.handler(message))
        .catch((err) => console.error(`[memory-bus] handler failed on ${topic}:`, err));
    }
  }

  async subscribe(groupId: string, topics: string[], handler: Handler): Promise<void> {
    if (this.groups.has(groupId)) throw new Error(`Group ${groupId} already subscribed`);
    this.groups.set(groupId, { topics: new Set(topics), handler, queue: Promise.resolve() });
  }

  /** Wait until every queued message, including ones published by handlers, is processed. */
  async drain(): Promise<void> {
    while (true) {
      const pending = [...this.groups.values()].map((g) => g.queue);
      await Promise.all(pending);
      const settled = [...this.groups.values()].every((g, i) => g.queue === pending[i]);
      if (settled) return;
    }
  }

  async close(): Promise<void> {
    await this.drain();
    this.groups.clear();
  }
}
