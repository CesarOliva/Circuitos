"use server";

import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { revalidatePath } from "next/cache";
import { isSavedCircuit } from "@/components/playground-circuit";
import { accountDb, inAccountTransaction } from "@/lib/account-db";
import { signedInUserId } from "@/lib/account-session";
import { isProjectId } from "@/lib/saved-projects";

export type ProjectSaveState = { id: string | null; message: string; needsLogin?: boolean };

export async function saveProject(previous: ProjectSaveState, formData: FormData): Promise<ProjectSaveState> {
  const id = previous?.id;
  if (id !== null && !isProjectId(id)) return { id: null, message: "Proyecto no encontrado." };

  const userId = await signedInUserId();
  if (!userId) return { id, message: "Inicia sesión para guardar el circuito.", needsLogin: true };

  const value = formData.get("nombre");
  const nombre = typeof value === "string" ? value.trim() : "";
  if (!nombre || nombre.length > 120) return { id, message: "Escribe un nombre de hasta 120 caracteres." };

  const contenido = formData.get("circuito");
  if (typeof contenido !== "string") return { id, message: "El circuito no tiene un formato válido." };
  let circuito: unknown;
  try {
    circuito = JSON.parse(contenido);
  } catch {
    return { id, message: "El circuito no tiene un formato válido." };
  }
  if (!isSavedCircuit(circuito)) return { id, message: "El circuito no tiene un formato válido." };

  let savedId = id;
  try {
    if (id) {
      const [result] = await accountDb().execute<ResultSetHeader>(
        `UPDATE proyectos_guardados SET nombre = ?, circuito = ?
         WHERE id = CAST(? AS UNSIGNED) AND usuario_id = CAST(? AS UNSIGNED)`,
        [nombre, contenido, id, userId],
      );
      if (!result.affectedRows) return { id, message: "Proyecto no encontrado." };
    } else {
      savedId = await inAccountTransaction(async connection => {
        await connection.execute(
          "INSERT INTO proyectos_guardados (usuario_id, nombre, circuito) VALUES (?, ?, ?)",
          [userId, nombre, contenido],
        );
        const [[row]] = await connection.query<(RowDataPacket & { id: string })[]>(
          "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id",
        );
        return row.id;
      });
    }
  } catch (error) {
    console.error("Error al guardar el circuito", error instanceof Error ? error.name : "Error");
    return { id, message: "No se pudo guardar el circuito. Intenta de nuevo." };
  }

  revalidatePath("/perfil");
  return { id: savedId, message: "Proyecto guardado." };
}
