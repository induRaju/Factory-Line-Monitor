-- Schema for the factory line monitor. Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS machines (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  type               TEXT NOT NULL,
  line               TEXT NOT NULL,
  max_temperature_c  REAL NOT NULL,
  max_vibration_mm_s REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry (
  machine_id     TEXT NOT NULL REFERENCES machines(id),
  ts             TIMESTAMPTZ NOT NULL,
  temperature_c  REAL NOT NULL,
  vibration_mm_s REAL NOT NULL,
  spindle_rpm    REAL NOT NULL,
  parts_count    INTEGER NOT NULL,
  state          TEXT NOT NULL,
  -- One row per machine per timestamp. Kafka delivers at least once, so a replayed message
  -- hits this key and is ignored instead of creating a duplicate.
  PRIMARY KEY (machine_id, ts)
);

CREATE TABLE IF NOT EXISTS alerts (
  id               BIGSERIAL PRIMARY KEY,
  machine_id       TEXT NOT NULL REFERENCES machines(id),
  type             TEXT NOT NULL,
  severity         TEXT NOT NULL CHECK (severity IN ('warning', 'critical')),
  message          TEXT NOT NULL,
  value            REAL,
  raised_at        TIMESTAMPTZ NOT NULL,
  cleared_at       TIMESTAMPTZ,
  acknowledged_at  TIMESTAMPTZ,
  acknowledged_by  TEXT
);

-- At most one open alert per machine and type, enforced by the database itself.
CREATE UNIQUE INDEX IF NOT EXISTS alerts_one_open_per_type
  ON alerts (machine_id, type) WHERE cleared_at IS NULL;
CREATE INDEX IF NOT EXISTS alerts_raised_at ON alerts (raised_at DESC);

INSERT INTO machines (id, name, type, line, max_temperature_c, max_vibration_mm_s) VALUES
  ('cnc-01',   'CNC Mill 1',      'cnc_mill',     'line1', 75, 7.1),
  ('cnc-02',   'CNC Mill 2',      'cnc_mill',     'line1', 75, 7.1),
  ('press-01', 'Stamping Press',  'press',        'line1', 65, 11.2),
  ('weld-01',  'Robotic Welder',  'robot_welder', 'line1', 85, 4.5),
  ('paint-01', 'Paint Booth',     'paint_booth',  'line1', 45, 2.8),
  ('conv-01',  'Main Conveyor',   'conveyor',     'line1', 60, 4.5)
ON CONFLICT (id) DO NOTHING;
