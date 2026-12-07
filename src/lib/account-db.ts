import "server-only";

import { createPool, type Pool, type PoolConnection } from "mysql2/promise";

let pool: Pool | undefined;

export class DatabaseConfigurationError extends Error {
  override name = "DatabaseConfigurationError";
}

export function accountDb() {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
  if (!DB_USER?.trim() || DB_PASSWORD === undefined) {
    throw new DatabaseConfigurationError("Completa DB_USER y DB_PASSWORD en .env con tu cuenta de MySQL.");
  }

  const host = DB_HOST || "127.0.0.1";
  pool ??= createPool({
    host,
    port: Number(DB_PORT || 3306),
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME || "circuitos",
    charset: "utf8mb4",
    allowPublicKeyRetrieval: host === "127.0.0.1" || host === "localhost" || host === "::1",
    connectionLimit: 5,
  });
  return pool;
}

export async function inAccountTransaction<T>(work: (connection: PoolConnection) => Promise<T>) {
  const connection = await accountDb().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}
