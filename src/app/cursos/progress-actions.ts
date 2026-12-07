"use server";

import { revalidatePath } from "next/cache";
import { content, findCourse } from "@/content";
import { signedInUserId } from "@/lib/account-session";
import { completeLesson } from "@/lib/course-progress";

export type LessonAnswer = {
  selected: number | null;
  saved?: boolean;
  needsLogin?: boolean;
  error?: string;
};

export async function submitLessonAnswer(
  _previous: LessonAnswer | null,
  formData: FormData,
): Promise<LessonAnswer | null> {
  const value = formData.get("respuesta");
  if (value === "reiniciar") return null;

  const courseSlug = formData.get("curso");
  const lessonSlug = formData.get("leccion");
  if (typeof courseSlug !== "string" || typeof lessonSlug !== "string") {
    return { selected: null, error: "Lección no encontrada." };
  }
  const course = await findCourse(courseSlug);
  if (!course) return { selected: null, error: "Curso no encontrado." };
  const lesson = await content.getLesson(course.subjectSlug, course.slug, lessonSlug);
  if (!lesson) return { selected: null, error: "Lección no encontrada." };

  const selected = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : -1;
  if (selected < 0 || selected >= lesson.quiz.options.length) {
    return { selected: null, error: "Selecciona una respuesta válida." };
  }
  if (selected !== lesson.quiz.answer) return { selected };

  const userId = await signedInUserId();
  if (!userId) return { selected, needsLogin: true };

  try {
    await completeLesson(userId, course, lesson.slug);
  } catch (error) {
    console.error("Error al registrar el avance", error instanceof Error ? error.name : "Error");
    return { selected, error: "No se pudo guardar el avance. Intenta de nuevo." };
  }

  const coursePath = `/cursos/${course.slug}`;
  revalidatePath("/cursos");
  revalidatePath(coursePath);
  revalidatePath(`${coursePath}/${lesson.slug}`);
  revalidatePath("/perfil");
  return { selected, saved: true };
}
