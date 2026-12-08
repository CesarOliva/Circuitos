import "server-only";

import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import type { CourseDetail } from "@/content";
import { accountDb, inAccountTransaction } from "./account-db";

type CourseKey = Pick<CourseDetail, "subjectSlug" | "slug">;

async function readCompletedLessons(db: Pool | PoolConnection, userId: string, course: CourseKey) {
  const [rows] = await db.execute<(RowDataPacket & { leccion_slug: string })[]>(
    `SELECT leccion_slug FROM lecciones_completadas
     WHERE usuario_id = CAST(? AS UNSIGNED) AND asignatura_slug = ? AND curso_slug = ?`,
    [userId, course.subjectSlug, course.slug],
  );
  return new Set(rows.map(row => row.leccion_slug));
}

export async function completedLessons(userId: string, course: CourseKey) {
  try {
    return await readCompletedLessons(accountDb(), userId, course);
  } catch (error) {
    console.error("Error al consultar el avance", error instanceof Error ? error.name : "Error");
    return null;
  }
}

export async function completeLesson(userId: string, course: CourseDetail, lessonSlug: string) {
  await inAccountTransaction(async connection => {
    const key = [userId, course.subjectSlug, course.slug];
    // Retiene el bloqueo de la fila del curso hasta registrar y calcular el avance.
    await connection.execute(
      `INSERT INTO cursos_completados (usuario_id, asignatura_slug, curso_slug) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE iniciado_en = iniciado_en`,
      key,
    );
    const lessons = await readCompletedLessons(connection, userId, course);
    if (!lessons.has(lessonSlug)) {
      await connection.execute(
        `INSERT INTO lecciones_completadas (usuario_id, asignatura_slug, curso_slug, leccion_slug)
         VALUES (?, ?, ?, ?)`,
        [...key, lessonSlug],
      );
      lessons.add(lessonSlug);
    }

    if (course.lessons.every(lesson => lessons.has(lesson.slug))) {
      await connection.execute(
        `UPDATE cursos_completados SET completado_en = CURRENT_TIMESTAMP
         WHERE usuario_id = CAST(? AS UNSIGNED) AND asignatura_slug = ? AND curso_slug = ?
           AND completado_en IS NULL`,
        key,
      );
    }
  });
}

export async function completedCourses(userId: string) {
  const [rows] = await accountDb().execute<(RowDataPacket & {
    asignatura_slug: string;
    curso_slug: string;
    completado_en: Date;
  })[]>(
    `SELECT asignatura_slug, curso_slug, completado_en FROM cursos_completados
     WHERE usuario_id = CAST(? AS UNSIGNED) AND completado_en IS NOT NULL
     ORDER BY completado_en DESC, curso_slug`,
    [userId],
  );
  return rows;
}
