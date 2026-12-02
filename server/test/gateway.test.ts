import { EventEmitter } from "node:events";

import type { MqttClient } from "mqtt";

import { MemoryBus } from "../src/bus/memory";
import { topics } from "../src/config";
import { parseTelemetry, startGateway } from "../src/gateway";
import { nextReading, PROFILES } from "../src/simulator";

const valid = {
  machineId: "cnc-01",
  ts: "2026-12-01T10:00:00.000Z",
  temperatureC: 61.2,
  vibrationMmS: 3.1,
  spindleRpm: 9010,
  partsCount: 120,
  state: "running",
};
const topic = "factory/line1/cnc-01/telemetry";

describe("parseTelemetry", () => {
  it("accepts a valid reading", () => {
    expect(parseTelemetry(topic, JSON.stringify(valid))).toEqual({ ok: true, reading: valid });
  });

  it("rejects payloads that are not JSON", () => {
    expect(parseTelemetry(topic, "not json")).toEqual({ ok: false, error: "payload is not JSON" });
  });

  it("rejects readings with out-of-range or missing fields", () => {
    const result = parseTelemetry(topic, JSON.stringify({ ...valid, temperatureC: 9999 }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("temperatureC") });
  });

  it("rejects a payload whose machine id does not match the topic", () => {
    const result = parseTelemetry("factory/line1/cnc-02/telemetry", JSON.stringify(valid));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("does not match") });
  });

  it("accepts what the simulator produces", () => {
    const sim = { profile: PROFILES[0], parts: 0, fault: null, faultTicks: 0, drift: 0 };
    const reading = nextReading(sim, 1000)!;
    expect(parseTelemetry(`factory/line1/${reading.machineId}/telemetry`, JSON.stringify(reading)).ok).toBe(true);
  });
});

describe("startGateway", () => {
  it("forwards valid readings keyed by machine and drops the rest", async () => {
    const fakeClient = Object.assign(new EventEmitter(), { subscribe: jest.fn() });
    const bus = new MemoryBus();
    const received: { key: string; value: string }[] = [];
    await bus.subscribe("test", [topics.telemetry], async (m) => {
      received.push(m);
    });

    const stats = startGateway(fakeClient as unknown as MqttClient, bus, new Set(["cnc-01"]));
    fakeClient.emit("message", topic, Buffer.from(JSON.stringify(valid)));
    fakeClient.emit("message", topic, Buffer.from("garbage"));
    fakeClient.emit(
      "message",
      "factory/line1/ghost-9/telemetry",
      Buffer.from(JSON.stringify({ ...valid, machineId: "ghost-9" })),
    );
    await new Promise((r) => setImmediate(r));
    await bus.drain();

    expect(stats).toEqual({ forwarded: 1, rejected: 2 });
    expect(received).toHaveLength(1);
    expect(received[0].key).toBe("cnc-01");
    expect(JSON.parse(received[0].value)).toEqual(valid);
  });
});
