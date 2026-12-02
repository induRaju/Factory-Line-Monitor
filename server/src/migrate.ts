import { migrate, pool } from "./db";

migrate()
  .then(() => console.log("Schema up to date."))
  .finally(() => pool.end());
