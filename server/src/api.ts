// REST API for the dashboard, plus a Server-Sent Events stream for live updates.
//
// Each API instance consumes Kafka with its own unique group id, so every instance receives
// every message and can push it to the browsers connected to it.

import { randomUUID } from "node:crypto";

import express, { type Request, type Response } from "express";
import { z } from "zod";

import type { Bus } from "./bus/index";
import { config, topics } from "./config";
import * as db from "./db";
import type { AlertMessage, Telemetry } from "./types";

export type LiveEvent =
  | { type: "telemetry"; data: Telemetry }
  | { type: "alert"; data: AlertMessage };

/** Keeps the list of connected browsers and sends each event to all of them. */
export class LiveHub {
  private clients = new Set<Response>();

  add(res: Response): void {
    this.clients.add(res);
    res.on("close", () => this.clients.delete(res));
  }

  broadcast(event: LiveEvent): void {
    const line = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
    for (const res of this.clients) res.write(line);
  }

  get size(): number {
    return this.clients.size;
  }
}

const AckBody = z.object({ by: z.string().trim().min(1).max(100) });
const HistoryQuery = z.object({ minutes: z.coerce.number().int().min(1).max(24 * 60).default(15) });
const AlertsQuery = z.object({
  status: z.enum(["open", "all"]).default("open"),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export function createApp(hub: LiveHub, publishAlert: (m: AlertMessage) => Promise<void>) {
  const app = express();
  app.use(express.json());

  // Wrap async handlers so a rejected promise becomes a 500, not a hung request.
  const route = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
    fn(req, res).catch((err) => {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", bus: config.bus, liveClients: hub.size });
  });

  app.get("/api/machines", route(async (_req, res) => {
    res.json(await db.machineSummaries());
  }));

  app.get("/api/machines/:id/telemetry", route(async (req, res) => {
    const query = HistoryQuery.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: query.error.issues[0].message });
    const machines = await db.loadMachines();
    if (!machines.has(req.params.id)) return res.status(404).json({ error: "Machine not found" });
    res.json(await db.telemetryHistory(req.params.id, query.data.minutes));
  }));

  app.get("/api/alerts", route(async (req, res) => {
    const query = AlertsQuery.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: query.error.issues[0].message });
    res.json(await db.listAlerts(query.data.status, query.data.limit));
  }));

  app.post("/api/alerts/:id/ack", route(async (req, res) => {
    const id = Number(req.params.id);
    const body = AckBody.safeParse(req.body);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid alert id" });
    if (!body.success) return res.status(400).json({ error: "Body must include who acknowledged: {\"by\": \"name\"}" });
    const alert = await db.acknowledgeAlert(id, body.data.by);
    if (!alert) return res.status(409).json({ error: "Alert not found or already acknowledged" });
    await publishAlert({ event: "acknowledged", alert });
    res.json(alert);
  }));

  app.get("/api/stream", (req, res) => {
    res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.flushHeaders();
    res.write(": connected\n\n");
    hub.add(res);
    // Comment lines every 15 s keep proxies from closing an idle connection.
    const keepAlive = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => clearInterval(keepAlive));
  });

  return app;
}

/** Feed bus messages to the hub. A unique group id means this instance gets every message. */
export async function connectLiveUpdates(bus: Bus, hub: LiveHub): Promise<void> {
  await bus.subscribe(`api-${randomUUID()}`, [topics.telemetry, topics.alerts], async ({ topic, value }) => {
    const data = JSON.parse(value);
    hub.broadcast(topic === topics.alerts ? { type: "alert", data } : { type: "telemetry", data });
  });
}

async function main(): Promise<void> {
  const { createBus } = await import("./bus/create");
  await db.migrate();
  const bus = await createBus("api");
  const hub = new LiveHub();
  await connectLiveUpdates(bus, hub);
  const app = createApp(hub, (m) => bus.publish(topics.alerts, m.alert.machineId, m));
  app.listen(config.apiPort, () => console.log(`[api] http://localhost:${config.apiPort}`));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
