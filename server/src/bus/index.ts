// The message bus between services. Kafka in production; an in-memory version for tests
// and the single-process dev mode. Services only depend on this interface.

export type BusMessage = { topic: string; key: string; value: string };
export type Handler = (message: BusMessage) => Promise<void>;

export interface Publisher {
  publish(topic: string, key: string, value: unknown): Promise<void>;
  close(): Promise<void>;
}

export interface Subscriber {
  /**
   * Consume messages from `topics`. Consumers sharing a `groupId` split the partitions
   * between them (each message handled once per group); different groups each get every message.
   */
  subscribe(groupId: string, topics: string[], handler: Handler): Promise<void>;
  close(): Promise<void>;
}

export type Bus = Publisher & Subscriber;
