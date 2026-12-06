import type { RowDataPacket } from "mysql2/promise";
import { accountDb } from "./account-db";

export async function courseFavorites(userId: string) {
  const [rows] = await accountDb().execute<(RowDataPacket & {
    asignatura_slug: string;
    curso_slug: string;
  })[]>(
    "SELECT asignatura_slug, curso_slug FROM cursos_favoritos WHERE usuario_id = ?",
    [userId],
  );
  return new Set(rows.map(row => `${row.asignatura_slug}/${row.curso_slug}`));
}
