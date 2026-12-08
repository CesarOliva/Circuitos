import "server-only";

import type { RowDataPacket } from "mysql2/promise";
import { isCircuitLayout, isSavedCircuit, type OpenedProject } from "@/components/playground-circuit";
import { accountDb } from "./account-db";

export function isProjectId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value)
    && (value.length < 20 || value <= "18446744073709551615");
}

export async function savedProjects(userId: string) {
  const [rows] = await accountDb().execute<(RowDataPacket & { id: string; nombre: string; actualizado_en: Date; layout: unknown })[]>(
    `SELECT CAST(id AS CHAR) AS id, nombre, actualizado_en,
       CASE WHEN JSON_VALID(circuito) THEN JSON_EXTRACT(circuito, '$.layout') END AS layout
     FROM proyectos_guardados WHERE usuario_id = CAST(? AS UNSIGNED)
     ORDER BY actualizado_en DESC, id DESC`,
    [userId],
  );
  return rows.map(({ layout, ...project }) => ({
    ...project,
    parts: isCircuitLayout(layout) ? layout.parts : [],
  }));
}

export async function openSavedProject(userId: string, id: string): Promise<OpenedProject | null> {
  const [[project]] = await accountDb().execute<(RowDataPacket & { nombre: string; circuito: unknown })[]>(
    `SELECT nombre, circuito FROM proyectos_guardados
     WHERE id = CAST(? AS UNSIGNED) AND usuario_id = CAST(? AS UNSIGNED)`,
    [id, userId],
  );
  if (!project || !isSavedCircuit(project.circuito)) return null;
  return { id, nombre: project.nombre, circuito: project.circuito };
}
