# Factory Line Monitor

Real-time monitoring for a manufacturing line. Machines stream sensor readings over **MQTT**, an
edge gateway forwards them into **Kafka**, a stream processor stores them in **PostgreSQL** and runs
alert rules, and a **React + Redux** dashboard shows every machine live and lets operators
acknowledge alerts.

**Stack:** TypeScript · Node.js · Express · MQTT · Kafka · PostgreSQL · React · Redux Toolkit · Jest · Cypress · Docker

```mermaid
flowchart LR
    M["Machines<br/>(simulator)"] -->|MQTT QoS 1<br/>factory/line1/+/telemetry| B[(Mosquitto)]
    B --> G["Gateway<br/>validate + key by machine"]
    G -->|machine-telemetry| K[(Kafka)]
    K -->|group: telemetry-processor| P["Processor<br/>store + rules engine"]
    P --> DB[(PostgreSQL)]
    P -->|machine-alerts| K
    K -->|group per API instance| A["API<br/>REST + SSE"]
    DB --> A
    A -->|Server-Sent Events| W["Dashboard<br/>React + Redux"]
```

## What it does

- **Live machine grid.** Temperature, vibration, parts per hour and a temperature trend for each
  machine, updated every second.
- **Alert rules.** Over-temperature (3 hot readings in a row, so one spike isn't an alarm),
  high vibration (10-reading rolling average), machine-reported faults, and offline detection
  when a machine goes silent for 15 seconds. Alerts clear on their own when readings recover.
- **Acknowledgements.** Operators acknowledge alerts by name; every dashboard sees it instantly.
- **History charts.** 15 minutes to 6 hours per machine, averaged into time buckets in SQL so the
  chart always gets about 300 points.

## How the data flows

1. **Simulator** (`server/src/simulator.ts`) plays six machines on Line 1 and publishes a JSON
   reading per machine per second over MQTT, the protocol real PLCs and IoT gateways use.
   Machines randomly drift into overheating, bearing wear, faults, or going offline.
2. **Gateway** (`gateway.ts`) subscribes to `factory/+/+/telemetry`, validates each payload with
   zod, rejects unknown machines and mismatched topics, and publishes to Kafka **keyed by machine
   id**, so all readings from one machine land on one partition, in order.
3. **Processor** (`processor.ts`) consumes as a consumer group, inserts readings idempotently,
   runs the rules engine (`rules.ts`), stores alert changes, and publishes them to `machine-alerts`.
4. **API** (`api.ts`) serves REST endpoints and a Server-Sent Events stream. Each API instance
   uses its own consumer group, so every instance receives every event for its connected browsers.
5. **Dashboard** (`web/`) loads state over REST, then applies live events to a Redux store. After
   a reconnect it refetches, because events sent while disconnected are gone.

## Quick start

Requirements: Node 22 and Docker.

```bash
npm install
docker compose up -d     # Postgres, Kafka, Mosquitto
npm run dev              # simulator, gateway, processor, API and dashboard
```

Open http://localhost:5173. Alerts start appearing within a minute or two; set
`FAULT_RATE=0.03` for a busier demo.

**Without Kafka:** `docker compose up -d postgres mosquitto` then `npm run dev:lite` runs the
gateway, processor and API in one process with an in-memory bus.

| Variable | Default |
| --- | --- |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/factory` |
| `MQTT_URL` | `mqtt://localhost:1883` |
| `KAFKA_BROKERS` | `localhost:9092` |
| `FAULT_RATE` | `0.004` (chance per machine per second of a new fault) |
| `OFFLINE_AFTER_MS` | `15000` |

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/machines` | Every machine with its latest reading, open alerts and parts in the last hour |
| GET | `/api/machines/:id/telemetry?minutes=15` | Bucketed history for charts (1 to 1440 minutes) |
| GET | `/api/alerts?status=open\|all&limit=100` | Alerts, newest first |
| POST | `/api/alerts/:id/ack` | Acknowledge `{"by": "name"}`. Returns 409 if already acknowledged |
| GET | `/api/stream` | Server-Sent Events: `telemetry` and `alert` events |
| GET | `/api/health` | Status and connected live clients |

## Testing

```bash
npm test                                   # server (Jest) + web (Jest + Testing Library)
KAFKA_BROKERS=localhost:9092 npm run test:kafka -w server   # needs docker compose Kafka
npm run build -w web && npm run e2e -w web # Cypress, API mocked with fixtures
```

- **Rules engine:** debouncing, rolling windows, severity, clearing, offline detection, restart recovery.
- **Gateway:** payload validation and keyed forwarding.
- **Pipeline:** readings in, alerts stored, live events out, acknowledgements back, against a
  real PostgreSQL database, including an idempotent replay of a duplicate message.
- **Kafka integration:** per-key ordering through a real broker (runs in CI).
- **Dashboard:** Redux slices and selectors, the alerts panel, and Cypress end-to-end flows.

GitHub Actions runs all of it, with Postgres and Kafka as service containers.

## Design decisions

| Decision | Why | Trade-off |
| --- | --- | --- |
| MQTT at the edge, Kafka in the backend | MQTT is light and built for unreliable plant networks; Kafka adds durable buffering, replay and consumer groups | Two brokers to run and monitor |
| Kafka key = machine id | Per-machine ordering, so the rules engine can keep state in memory | A hot machine can't be spread across partitions |
| In-memory rule state | Fast, no database round-trip per reading | Lost on restart or rebalance; open alerts are reloaded from the database, but rolling windows start over |
| At-least-once delivery + idempotent writes | `(machine_id, ts)` primary key makes a replayed message a no-op, and rules skip it | Exactly-once would need Kafka transactions |
| One open alert per machine and type, enforced by a partial unique index | The database guarantees no duplicates, even with several processors | Severity is fixed when the alert opens |
| Server-Sent Events instead of WebSockets | Updates only flow server → browser; SSE is plain HTTP and reconnects on its own | No browser → server messages on the same connection |
| Plain PostgreSQL for time series | One database, simple SQL; `date_bin` buckets long ranges | At high volume TimescaleDB or a time-series store would compress and partition better |
| Bus interface with Kafka and in-memory versions | Tests and the lite mode run without a broker | The memory bus has no partitions or persistence |

## Scaling it

- **More machines:** add partitions and run more processor instances in the same group; Kafka
  rebalances partitions across them.
- **More dashboards:** run more API instances; each has its own consumer group.
- **More data:** batch inserts with `eachBatch`, move telemetry to TimescaleDB hypertables, and
  keep raw readings short-term with downsampled rollups for long-term trends.

## Roadmap

- [ ] Escalate an open alert's severity when a reading crosses the critical margin
- [ ] Bridge an OPC UA server as a second data source
- [ ] Operator authentication and an audit log for acknowledgements
- [ ] OEE (availability × performance × quality) per machine and shift
- [ ] Dead-letter topic for invalid messages instead of logging them
