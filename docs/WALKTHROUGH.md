# Code walkthrough and interview prep

Read the files in this order. Each section lists questions an interviewer for a full-stack or
manufacturing-software role is likely to ask, with the short answer. If you can explain these
without looking, you own the project.

## 1. MQTT and the simulator: `server/src/simulator.ts`

Machines publish JSON readings to topics like `factory/line1/cnc-01/telemetry` with QoS 1.

- *Why MQTT for devices?* It's lightweight, works over flaky networks, and is the standard for
  IoT and PLC gateways. Devices publish to a broker and don't need to know who consumes.
- *What is QoS 1?* At-least-once: the broker acknowledges each message, and the client resends if
  it doesn't get the ack. QoS 0 is fire-and-forget; QoS 2 is exactly-once but slower.
- *What does the `+` in `factory/+/+/telemetry` mean?* A single-level wildcard: any line, any machine.

## 2. Gateway: `server/src/gateway.ts`

- *Why validate here?* Bad data from one device shouldn't crash or pollute everything downstream.
  The gateway is the trust boundary.
- *Why check the topic matches the payload?* A misconfigured device could report another machine's id.
- *Why key Kafka messages by machine id?* Kafka only guarantees order within a partition. The
  same key always goes to the same partition, so each machine's readings stay in order.

## 3. Kafka: `server/src/bus/kafka.ts`

- *What's a consumer group?* Consumers sharing a group id split the partitions; each message is
  processed once per group. Different groups each get every message.
- *Why does each API instance use its own group?* Each one needs every event for its own browsers.
- *What is at-least-once delivery?* Offsets are committed after processing. If the processor
  crashes before committing, the message is redelivered, so handlers must be idempotent.
- *Why Kafka and not only MQTT?* Kafka keeps messages on disk, so consumers can fall behind,
  restart, or replay history, and it scales with partitions.

## 4. Processor and rules: `server/src/processor.ts`, `server/src/rules.ts`

- *How do you avoid false alarms?* Debouncing (3 hot readings in a row) and a rolling average
  for vibration.
- *Where does rule state live, and what if the processor restarts?* In memory, per machine. Open
  alerts are reloaded from the database, so none are duplicated; rolling windows start over.
- *How is a replayed message handled?* `ON CONFLICT (machine_id, ts) DO NOTHING`; if nothing was
  inserted, the rules are skipped.
- *How do you guarantee one open alert per type?* A partial unique index:
  `UNIQUE (machine_id, type) WHERE cleared_at IS NULL`. The database enforces it even with
  several processors running.

## 5. SQL: `server/src/db.ts`, `server/sql/schema.sql`

- *How do you get each machine's latest reading efficiently?* `LEFT JOIN LATERAL ... ORDER BY ts
  DESC LIMIT 1`, which uses the `(machine_id, ts)` primary key index.
- *How do you chart 6 hours without sending 21,600 points?* `date_bin` groups readings into time
  buckets and averages them, so about 300 points come back.
- *How would you handle years of data?* Retention (already deletes after 24 h), rollup tables,
  or TimescaleDB hypertables with compression.

## 6. API and live updates: `server/src/api.ts`

- *Why SSE?* One-way server-to-browser updates over plain HTTP, with automatic reconnect.
- *What happens to events while a browser is disconnected?* They're lost, so the dashboard
  refetches the full state after reconnecting.
- *Why the keep-alive comments every 15 s?* Proxies and load balancers close idle connections.

## 7. Dashboard: `web/src/store`, `web/src/hooks/useLiveUpdates.ts`

- *Why Redux here?* Many components read the same live data (cards, header counts, alerts
  panel), and events arrive from outside React. A single store with reducers keeps updates
  predictable and easy to test.
- *What does `createSelector` do?* Memoizes derived data, so components re-render only when
  their inputs change, which matters at several updates per second.
- *Why ignore out-of-order readings?* A late message shouldn't move a card backwards in time.

## 8. Testing

- Unit tests for the rules engine, gateway, slices and selectors (Jest).
- Pipeline tests against real PostgreSQL with the in-memory bus.
- A Kafka integration test against a real broker in CI.
- Cypress end-to-end tests with the API mocked by fixtures.

*Why mock the API in Cypress?* It makes the tests fast and deterministic. The pipeline tests
already cover the backend.

## Make it yours

Interviewers ask "what was hard?" and "what would you change?". Build at least one of these
yourself and commit it separately:

1. **Severity escalation.** An open over-temperature warning should become critical when the
   reading crosses the critical margin. You'll touch the rules engine, the database update, a
   new alert event, and the reducer. It's a full-stack change.
2. **A new rule:** a machine running but producing no parts for 5 minutes (a stalled machine).
3. **Batching:** switch the processor to `eachBatch` and insert readings in one statement. Measure
   throughput before and after with `SIM_INTERVAL_MS=50`.
4. **A dead-letter topic** for invalid messages, with a count on the dashboard.
