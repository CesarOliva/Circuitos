"use server";

import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { RowDataPacket } from "mysql2/promise";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { accountDb } from "@/lib/account-db";
import { createSession, sessionCookie, sessionHash, setSessionCookie } from "@/lib/account-session";

const deriveKey = promisify(scrypt);

export async function login(_previous: string | null, formData: FormData) {
  const input = formData.get("email");
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  const password = formData.get("password");
  if (!email || email.length > 254 || typeof password !== "string" || password.length > 128) {
    return "Correo o contraseña incorrectos.";
  }

  try {
    const db = accountDb();
    const [rows] = await db.execute<(RowDataPacket & { id: string; password_hash: string })[]>(
      "SELECT CAST(id AS CHAR) AS id, password_hash FROM usuarios WHERE email = ?",
      [email],
    );
    const account = rows[0];
    const hash = /^scrypt:([a-f0-9]{32}):([a-f0-9]{128})$/.exec(account?.password_hash ?? "");
    const key = (await deriveKey(password, hash?.[1] ?? "0".repeat(32), 64)) as Buffer;
    if (!account || !hash || !timingSafeEqual(key, Buffer.from(hash[2], "hex"))) {
      return "Correo o contraseña incorrectos.";
    }

    await setSessionCookie(await createSession(db, account.id));
  } catch (error) {
    console.error("Error al iniciar sesión", error instanceof Error ? error.name : undefined);
    return "No se pudo iniciar sesión. Intenta de nuevo.";
  }
  redirect("/");
}

export async function logout() {
  const store = await cookies();
  const token = store.get(sessionCookie)?.value;
  if (token) {
    await accountDb().execute("DELETE FROM sesiones WHERE token_hash = ?", [sessionHash(token)]);
  }
  store.delete(sessionCookie);
  redirect("/");
}
