// Runs before each test file: point at a separate test database and the in-memory bus.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/factory_test";
process.env.BUS = "memory";
process.env.OFFLINE_AFTER_MS = "15000";
