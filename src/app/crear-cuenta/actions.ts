"use server";

import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import type { RowDataPacket } from "mysql2/promise";
import { redirect } from "next/navigation";
import { accountDb } from "@/lib/account-db";
import { createSession, setSessionCookie } from "@/lib/account-session";

const deriveKey = promisify(scrypt);

export async function register(
  _previous: string | null,
  formData: FormData,
): Promise<string> {
  const input = formData.get("email");
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  const password = formData.get("password");

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Escribe un correo válido.";
  }

  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return "Usa entre 8 y 128 caracteres para tu contraseña.";
  }

  try {
    const salt = randomBytes(16).toString("hex");
    const key = (await deriveKey(password, salt, 64)) as Buffer;
    const connection = await accountDb().getConnection();
    let token: string;
    try {
      await connection.beginTransaction();
      await connection.execute(
        "INSERT INTO usuarios (email, password_hash) VALUES (?, ?)",
        [email, `scrypt:${salt}:${key.toString("hex")}`],
      );
      const [[account]] = await connection.query<(RowDataPacket & { id: string })[]>(
        "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id",
      );
      token = await createSession(connection, account.id);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await setSessionCookie(token);
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined;
    if (code === "ER_DUP_ENTRY") {
      return "Ya existe una cuenta con ese correo.";
    }

    console.error("Error al crear cuenta en MySQL", code);
    return "No se pudo crear la cuenta. Intenta de nuevo.";
  }
  redirect("/");
}
