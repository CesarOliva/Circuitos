import { createPool, type Pool } from "mysql2/promise";

let pool: Pool | undefined;

export function accountDb() {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
  if (!DB_USER || DB_PASSWORD === undefined || !DB_NAME) {
    throw new Error("Falta configurar la conexión a MySQL.");
  }

  pool ??= createPool({
    host: DB_HOST || "127.0.0.1",
    port: Number(DB_PORT || 3306),
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    connectionLimit: 5,
  });
  return pool;
}
