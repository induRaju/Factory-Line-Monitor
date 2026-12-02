import { Kafka, logLevel, type Consumer, type Producer } from "kafkajs";

import { topics as appTopics } from "../config";
import type { Bus, Handler } from "./index";

const PARTITIONS = 3;

/**
 * Kafka-backed bus.
 *
 * Messages are keyed by machine id, so every reading from one machine lands on the same
 * partition and is processed in order by the same consumer. That ordering is what lets the
 * rules engine keep per-machine state (like "3 hot readings in a row") in memory.
 */
export class KafkaBus implements Bus {
  private kafka: Kafka;
  private producer: Producer | null = null;
  private consumers: Consumer[] = [];

  constructor(brokers: string[], clientId: string) {
    this.kafka = new Kafka({ clientId, brokers, logLevel: logLevel.WARN });
  }

  /** Create the topics up front with several partitions, so consumers can scale out. */
  async ensureTopics(): Promise<void> {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({
        waitForLeaders: true,
        topics: Object.values(appTopics).map((topic) => ({ topic, numPartitions: PARTITIONS })),
      });
    } finally {
      await admin.disconnect();
    }
  }

  async publish(topic: string, key: string, value: unknown): Promise<void> {
    if (!this.producer) {
      this.producer = this.kafka.producer({ allowAutoTopicCreation: false });
      await this.producer.connect();
    }
    await this.producer.send({ topic, messages: [{ key, value: JSON.stringify(value) }] });
  }

  async subscribe(groupId: string, topics: string[], handler: Handler): Promise<void> {
    const consumer = this.kafka.consumer({ groupId });
    await consumer.connect();
    await consumer.subscribe({ topics, fromBeginning: false });
    // eachMessage commits offsets after the handler resolves: at-least-once delivery.
    // Handlers must therefore be idempotent (the processor uses ON CONFLICT for this).
    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        await handler({
          topic,
          key: message.key?.toString() ?? "",
          value: message.value?.toString() ?? "",
        });
      },
    });
    this.consumers.push(consumer);
  }

  async close(): Promise<void> {
    await Promise.all(this.consumers.map((c) => c.disconnect()));
    await this.producer?.disconnect();
  }
}
