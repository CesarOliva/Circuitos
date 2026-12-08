import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { cache } from "react";
import { accountDb } from "./account-db";

const sessionCookie = "circuitos_session";
const sessionIssuer = "circuitos";
const sessionAudience = "circuitos-web";
const sessionSeconds = 2 * 60 * 60;

function sessionKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new Error("Configura SESSION_SECRET con 32 bytes en hexadecimal.");
  }
  return Buffer.from(secret, "hex");
}

function sessionHash(token: string) {
  return createHash("sha256").update(token).digest();
}

export async function createSession(db: Pool | PoolConnection, userId: string) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + sessionSeconds;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(sessionIssuer)
    .setAudience(sessionAudience)
    .setSubject(userId)
    .setJti(randomUUID())
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(sessionKey());

  await db.execute(
    "INSERT INTO sesiones (token_hash, usuario_id, expira_en) VALUES (?, ?, FROM_UNIXTIME(?))",
    [sessionHash(token), userId, expiresAt],
  );
  return { token, expiresAt };
}

export async function setSessionCookie({ token, expiresAt }: Awaited<ReturnType<typeof createSession>>) {
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt * 1000),
  });
}

async function verifiedCookieSession() {
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;

  let userId: string | undefined;
  try {
    const { payload } = await jwtVerify(token, sessionKey(), {
      algorithms: ["HS256"],
      typ: "JWT",
      issuer: sessionIssuer,
      audience: sessionAudience,
      maxTokenAge: sessionSeconds,
      requiredClaims: ["sub", "jti", "iat", "exp"],
    });
    userId = payload.sub;
  } catch {
    return null;
  }

  if (!userId || !/^[1-9][0-9]{0,19}$/.test(userId)) return null;
  return { userId, tokenHash: sessionHash(token) };
}

export const signedInUserId = cache(async () => {
  const session = await verifiedCookieSession();
  if (!session) return null;

  try {
    const [rows] = await accountDb().execute<RowDataPacket[]>(
      "SELECT 1 FROM sesiones WHERE token_hash = ? AND usuario_id = ? AND expira_en > CURRENT_TIMESTAMP",
      [session.tokenHash, session.userId],
    );
    return rows.length > 0 ? session.userId : null;
  } catch (error) {
    console.error("Error al consultar la sesión", error instanceof Error ? error.name : "Error");
    return null;
  }
});

export async function clearSessionCookie() {
  (await cookies()).delete(sessionCookie);
}

export async function revokeCurrentSession() {
  const session = await verifiedCookieSession();
  if (session) {
    await accountDb().execute(
      "DELETE FROM sesiones WHERE token_hash = ? AND usuario_id = CAST(? AS UNSIGNED)",
      [session.tokenHash, session.userId],
    );
  }
  await clearSessionCookie();
}
