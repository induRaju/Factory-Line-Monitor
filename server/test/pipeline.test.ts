// End-to-end through the processor and API, against a real Postgres database and the
// in-memory bus: readings in, alerts stored, live events out, acknowledgements back.

import request from "supertest";

import { connectLiveUpdates, createApp, LiveHub, type LiveEvent } from "../src/api";
import { MemoryBus } from "../src/bus/memory";
import { topics } from "../src/config";
import * as db from "../src/db";
import { startProcessor } from "../src/processor";
import { TEMP_CONSECUTIVE } from "../src/rules";
import type { Telemetry } from "../src/types";

let bus: MemoryBus;
let hub: LiveHub & { events: LiveEvent[] };
let processor: Awaited<ReturnType<typeof startProcessor>>;
let app: ReturnType<typeof createApp>;

// Recent timestamps, so "last hour" queries include them.
let clock = Date.now() - 10 * 60_000;
function reading(overrides: Partial<Telemetry> = {}): Telemetry {
  clock += 1000;
  return {
    machineId: "weld-01",
    ts: new Date(clock).toISOString(),
    temperatureC: 66,
    vibrationMmS: 1.8,
    spindleRpm: 0,
    partsCount: 100,
    state: "running",
    ...overrides,
  };
}

async function send(...readings: Telemetry[]) {
  for (const r of readings) await bus.publish(topics.telemetry, r.machineId, r);
  await bus.drain();
}

beforeAll(async () => {
  await db.migrate();
  await db.pool.query("TRUNCATE telemetry, alerts RESTART IDENTITY");
  bus = new MemoryBus();
  const recorder = new LiveHub() as LiveHub & { events: LiveEvent[] };
  recorder.events = [];
  const broadcast = recorder.broadcast.bind(recorder);
  recorder.broadcast = (event) => {
    recorder.events.push(event);
    broadcast(event);
  };
  hub = recorder;
  await connectLiveUpdates(bus, hub);
  processor = await startProcessor(bus, await db.loadMachines());
  app = createApp(hub, (m) => bus.publish(topics.alerts, m.alert.machineId, m));
});

afterAll(async () => {
  await bus.close();
  await db.pool.end();
});

test("stores readings and ignores a replayed message", async () => {
  const r = reading({ partsCount: 100 });
  await send(r, r);
  expect(processor.stats).toMatchObject({ processed: 1, duplicates: 1 });
  const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM telemetry");
  expect(rows[0].n).toBe(1);
});

test("hot readings raise one alert, stored and pushed live", async () => {
  const hot = Array.from({ length: TEMP_CONSECUTIVE + 2 }, () => reading({ temperatureC: 99, partsCount: 130 }));
  await send(...hot);

  const open = await db.listAlerts("open");
  expect(open).toHaveLength(1);
  expect(open[0]).toMatchObject({ machineId: "weld-01", type: "OVER_TEMPERATURE", severity: "critical" });

  const alertEvents = hub.events.filter((e) => e.type === "alert");
  expect(alertEvents).toEqual([{ type: "alert", data: expect.objectContaining({ event: "raised" }) }]);
  expect(hub.events.some((e) => e.type === "telemetry")).toBe(true);
});

test("GET /api/machines shows latest reading, open alerts and output", async () => {
  const res = await request(app).get("/api/machines").expect(200);
  const weld = res.body.find((m: { id: string }) => m.id === "weld-01");
  expect(weld).toMatchObject({ openAlerts: 1, partsLastHour: 30, latest: { temperatureC: 99, state: "running" } });
  expect(res.body.find((m: { id: string }) => m.id === "paint-01").latest).toBeNull();
});

test("acknowledging an alert works once and is broadcast", async () => {
  const [alert] = await db.listAlerts("open");
  await request(app).post(`/api/alerts/${alert.id}/ack`).send({}).expect(400);
  const res = await request(app).post(`/api/alerts/${alert.id}/ack`).send({ by: "Indu" }).expect(200);
  expect(res.body).toMatchObject({ acknowledgedBy: "Indu" });
  await request(app).post(`/api/alerts/${alert.id}/ack`).send({ by: "Indu" }).expect(409);
  await bus.drain();
  expect(hub.events.at(-1)).toMatchObject({ type: "alert", data: { event: "acknowledged" } });
});

test("cooling down clears the alert", async () => {
  await send(reading({ temperatureC: 70 }));
  expect(await db.listAlerts("open")).toHaveLength(0);
  const all = (await request(app).get("/api/alerts?status=all").expect(200)).body;
  expect(all[0].clearedAt).not.toBeNull();
});

test("a silent machine is raised as offline", async () => {
  await processor.checkOffline(clock + 60_000);
  await bus.drain();
  const [offline] = await db.listAlerts("open");
  expect(offline).toMatchObject({ type: "OFFLINE", machineId: "weld-01" });
});

test("telemetry history and validation", async () => {
  const points = (await request(app).get("/api/machines/weld-01/telemetry?minutes=60").expect(200)).body;
  expect(points.length).toBeGreaterThan(0);
  expect(points[0]).toEqual({ ts: expect.any(String), temperatureC: expect.any(Number), vibrationMmS: expect.any(Number) });
  await request(app).get("/api/machines/nope/telemetry").expect(404);
  await request(app).get("/api/machines/weld-01/telemetry?minutes=0").expect(400);
  await request(app).get("/api/alerts?status=bogus").expect(400);
});
