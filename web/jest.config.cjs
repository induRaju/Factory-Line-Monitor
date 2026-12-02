/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "jsdom",
  roots: ["<rootDir>/test"],
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: { jsx: "react-jsx", module: "commonjs", esModuleInterop: true } }],
  },
  moduleNameMapper: { "\\.css$": "<rootDir>/test/style-stub.cjs" },
  setupFilesAfterEnv: ["@testing-library/jest-dom"],
};
