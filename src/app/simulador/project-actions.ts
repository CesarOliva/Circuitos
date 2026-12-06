"use server";

import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type { SavedCircuit } from "@/components/playground";
import { accountDb } from "@/lib/account-db";
import { signedInAccount } from "@/lib/account-session";

type ProjectSummary = { id: string; nombre: string };
const validId = (id: string) => /^[1-9][0-9]{0,19}$/.test(id);

export async function listProjects() {
  const account = await signedInAccount();
  if (!account) return { error: "Inicia sesión para ver tus proyectos." } as const;

  const [rows] = await accountDb().execute<(RowDataPacket & ProjectSummary)[]>(
    "SELECT CAST(id AS CHAR) AS id, nombre FROM trabajos WHERE usuario_id = ? ORDER BY id DESC",
    [account.id],
  );
  return { projects: rows.map(({ id, nombre }) => ({ id, nombre })) };
}

export async function openProject(id: string) {
  const account = await signedInAccount();
  if (!account) return { error: "Inicia sesión para abrir tus proyectos." } as const;
  if (!validId(id)) return { error: "Proyecto no encontrado." } as const;

  const [rows] = await accountDb().execute<(RowDataPacket & { nombre: string; contenido: SavedCircuit })[]>(
    "SELECT nombre, contenido FROM trabajos WHERE id = ? AND usuario_id = ?",
    [id, account.id],
  );
  const project = rows[0];
  if (!project) return { error: "Proyecto no encontrado." } as const;
  return { nombre: project.nombre, contenido: project.contenido };
}

export async function saveProject(id: string | null, name: string, circuit: SavedCircuit) {
  const account = await signedInAccount();
  if (!account) return { error: "Inicia sesión para guardar tu proyecto." } as const;

  const nombre = typeof name === "string" ? name.trim() : "";
  if (!nombre || nombre.length > 120 || (id !== null && !validId(id))) {
    return { error: "Escribe un nombre válido para el proyecto." } as const;
  }
  if (!Array.isArray(circuit?.layout?.parts) || !Array.isArray(circuit.layout.wires)
    || typeof circuit.sketch !== "string"
    || !["arduino-uno-r3", "esp32-devkit-v1"].includes(circuit.sketchBoard)) {
    return { error: "El circuito no tiene un formato válido." } as const;
  }

  const serialized = JSON.stringify(circuit);
  const db = accountDb();
  if (id) {
    const [result] = await db.execute<ResultSetHeader>(
      "UPDATE trabajos SET nombre = ?, contenido = ? WHERE id = ? AND usuario_id = ?",
      [nombre, serialized, id, account.id],
    );
    if (!result.affectedRows) return { error: "Proyecto no encontrado." } as const;
    return { id, nombre };
  }

  const connection = await db.getConnection();
  try {
    await connection.execute(
      "INSERT INTO trabajos (usuario_id, nombre, contenido) VALUES (?, ?, ?)",
      [account.id, nombre, serialized],
    );
    const [[row]] = await connection.query<(RowDataPacket & { id: string })[]>(
      "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id",
    );
    return { id: row.id, nombre };
  } finally {
    connection.release();
  }
}
