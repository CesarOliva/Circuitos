"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { content } from "@/content";
import { accountDb } from "@/lib/account-db";
import { signedInAccount } from "@/lib/account-session";

export async function saveCourseFavorite(subject: string, course: string, favorite: boolean) {
  const account = await signedInAccount();
  if (!account) redirect("/iniciar-sesion");
  if (typeof favorite !== "boolean" || !await content.getCourse(subject, course)) return;

  const db = accountDb();
  const key = [account.id, subject, course];
  if (favorite) {
    try {
      await db.execute(
        "INSERT INTO cursos_favoritos (usuario_id, asignatura_slug, curso_slug) VALUES (?, ?, ?)",
        key,
      );
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ER_DUP_ENTRY")) throw error;
    }
  } else {
    await db.execute(
      "DELETE FROM cursos_favoritos WHERE usuario_id = ? AND asignatura_slug = ? AND curso_slug = ?",
      key,
    );
  }

  revalidatePath("/cursos");
  revalidatePath(`/cursos/${course}`);
}
