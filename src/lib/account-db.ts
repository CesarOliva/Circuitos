import "server-only";

import { createPool, type Pool, type PoolConnection } from "mysql2/promise";

let pool: Pool | undefined;

export class DatabaseConfigurationError extends Error {
  override name = "DatabaseConfigurationError";
}

export function accountDb() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new DatabaseConfigurationError("Configura DATABASE_URL con la URL MySQL de Railway.");
  }

  let url: URL;
  let database: string;
  let user: string;
  let password: string;
  try {
    url = new URL(databaseUrl);
    database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    if (url.protocol !== "mysql:" || !url.hostname || !user || !password || !database) throw new Error();
  } catch {
    throw new DatabaseConfigurationError("DATABASE_URL debe ser una URL MySQL válida de Railway.");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  const isLoopback = ["127.0.0.1", "localhost", "::1"].includes(host);
  const isRailwayPrivateHost = host.endsWith(".railway.internal");
  const isVercel = process.env.VERCEL === "1";
  const tlsCa = process.env.MYSQL_SSL_CA?.replace(/\\n/g, "\n").trim();
  if (tlsCa && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(tlsCa)) {
    throw new DatabaseConfigurationError("MYSQL_SSL_CA debe contener un certificado CA en formato PEM.");
  }
  if (isVercel && (isLoopback || isRailwayPrivateHost)) {
    throw new DatabaseConfigurationError("En Vercel, DATABASE_URL debe usar el host y puerto públicos TCP de Railway.");
  }
  if (isVercel && !tlsCa) {
    throw new DatabaseConfigurationError("En Vercel, configura MYSQL_SSL_CA con la CA pública de este servicio MySQL.");
  }

  pool ??= createPool({
    host,
    port: Number(url.port || 3306),
    user,
    password,
    database,
    charset: "utf8mb4",
    connectionLimit: 1,
    ...(isLoopback
      // El túnel SSH de Railway cifra la conexión hasta la base.
      ? { allowPublicKeyRetrieval: true }
      : {
          ssl: {
            rejectUnauthorized: true,
            // Railway's TCP proxy passes through MySQL's generated certificate, so its CN is not the proxy hostname.
            verifyIdentity: !isVercel,
            ...(tlsCa ? { ca: tlsCa } : {}),
          },
        }),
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
