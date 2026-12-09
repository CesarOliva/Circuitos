"use server";

import { hash, verify } from "@node-rs/argon2";
import type { RowDataPacket } from "mysql2/promise";
import { redirect } from "next/navigation";
import { accountDb, DatabaseConfigurationError } from "@/lib/account-db";
import { createSession, setSessionCookie } from "@/lib/account-session";

type UserIdRow = RowDataPacket & { id: string };
type CredentialsRow = UserIdRow & { password_hash: string };

const passwordOptions = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
// Iguala el trabajo de verificación cuando el correo no está registrado.
const dummyPasswordHash = "$argon2id$v=19$m=19456,t=2,p=1$XNtHg7bsLU22c1e8yGlsOw$9O8tukkyKmfLg12hpfAQpWzRLiKswiJONsRU/zzm10c";

const databaseErrors = new Map([
  ["ECONNREFUSED", "Railway MySQL no responde. Revisa que el endpoint TCP esté activo y DATABASE_URL sea correcta."],
  ["ER_ACCESS_DENIED_ERROR", "Railway rechazó la conexión. Revisa la variable DATABASE_URL del entorno."],
  ["ER_DBACCESS_DENIED_ERROR", "El usuario de Railway no tiene acceso a la base indicada en DATABASE_URL."],
  ["ER_TABLEACCESS_DENIED_ERROR", "El usuario de MySQL necesita permisos SELECT e INSERT en usuarios y sesiones."],
  ["ER_BAD_DB_ERROR", "La base indicada en DATABASE_URL no existe en Railway."],
  ["ER_NO_SUCH_TABLE", "Revisa que el esquema de MySQL tenga las tablas usuarios y sesiones."],
  ["ER_BAD_FIELD_ERROR", "El esquema de MySQL tiene una versión distinta. Revisa las columnas de usuarios y sesiones."],
]);

function authFailure(error: unknown, message: string) {
  const code = error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
  const tlsDiagnostic = code === "HANDSHAKE_SSL_ERROR" && error instanceof Error
    ? error.message.replace(/[\r\n]/g, " ").slice(0, 160)
    : undefined;
  console.error(message, code ?? (error instanceof Error ? error.name : "Error"), tlsDiagnostic ?? "");

  if (process.env.NODE_ENV === "development") {
    if (error instanceof DatabaseConfigurationError) return error.message;
    const databaseMessage = code && databaseErrors.get(code);
    if (databaseMessage) return databaseMessage;
  }

  return `${message}. Intenta de nuevo.`;
}

function textField(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function validEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function login(_previous: string | null, formData: FormData) {
  const email = textField(formData, "email").trim().toLowerCase();
  const password = textField(formData, "password");
  const invalidCredentials = "Correo o contraseña incorrectos.";
  if (!validEmail(email) || !password || password.length > 128) return invalidCredentials;

  try {
    const db = accountDb();
    const [[account]] = await db.execute<CredentialsRow[]>(
      "SELECT CAST(id AS CHAR) AS id, password_hash FROM usuarios WHERE email = ?",
      [email],
    );
    const validPassword = await verify(account?.password_hash ?? dummyPasswordHash, password);
    if (!account || !validPassword) return invalidCredentials;

    await setSessionCookie(await createSession(db, account.id));
  } catch (error) {
    return authFailure(error, "No se pudo iniciar sesión");
  }

  redirect("/");
}

export async function register(_previous: string | null, formData: FormData) {
  const nombre = textField(formData, "nombre").trim();
  const email = textField(formData, "email").trim().toLowerCase();
  const password = textField(formData, "password");

  if (!nombre || nombre.length > 120) return "Escribe un nombre de hasta 120 caracteres.";
  if (!validEmail(email)) return "Escribe un correo válido.";
  if (password.length < 8 || password.length > 128) return "Usa entre 8 y 128 caracteres para tu contraseña.";

  try {
    const db = accountDb();
    const passwordHash = await hash(password, passwordOptions);
    const connection = await db.getConnection();
    let session;

    try {
      await connection.beginTransaction();
      await connection.execute(
        "INSERT INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)",
        [nombre, email, passwordHash],
      );
      const [[account]] = await connection.query<UserIdRow[]>(
        "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id",
      );
      session = await createSession(connection, account.id);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    await setSessionCookie(session);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ER_DUP_ENTRY") {
      return "Ya existe una cuenta con ese correo.";
    }
    return authFailure(error, "No se pudo crear la cuenta");
  }

  redirect("/");
}
