import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { accountDb } from "./account-db";

export const sessionCookie = "circuitos_session";

export function sessionHash(token: string) {
  return createHash("sha256").update(token).digest();
}

export async function createSession(db: Pool | PoolConnection, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.execute(
    "INSERT INTO sesiones (token_hash, usuario_id) VALUES (?, ?)",
    [sessionHash(token), userId],
  );
  return token;
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 400 * 24 * 60 * 60,
  });
}

export async function signedInAccount() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;

  const [rows] = await accountDb().execute<(RowDataPacket & { id: string; email: string })[]>(
    "SELECT CAST(u.id AS CHAR) AS id, u.email FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ?",
    [sessionHash(token)],
  );
  return rows[0] ?? null;
}

export async function signedInEmail() {
  return (await signedInAccount())?.email ?? null;
}
