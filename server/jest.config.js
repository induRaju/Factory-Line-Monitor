/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/test/**/*.test.ts"],
  setupFiles: ["<rootDir>/test/setup-env.ts"],
  globalSetup: "<rootDir>/test/global-setup.ts",
  // The Kafka test needs a real broker; run it on its own with `npm run test:kafka`.
  testPathIgnorePatterns: ["/node_modules/", "kafka.integration"],
};
