import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { content } from "@/content";
import { CourseArt } from "@/components/cursos/course-art";
import { signedInUserId } from "@/lib/account-session";
import { completedCourses } from "@/lib/course-progress";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = {
  title: "Cursos",
  description: "Cursos cortos por asignatura, con lecciones y un quiz al final de cada una.",
};

export default async function CursosPage() {
  const [courses, userId] = await Promise.all([content.listCourses(), signedInUserId()]);
  const completions = userId ? await completedCourses(userId).catch(error => {
    console.error("Error al consultar los cursos completados", error instanceof Error ? error.name : "Error");
    return [];
  }) : [];
  const completed = new Set(completions.map(row => `${row.asignatura_slug}/${row.curso_slug}`));

  return (
    <main className="edu edu-courses">
      <h1>Cursos</h1>
      <p className="edu-lead">
        Elige un curso. Cada uno tiene lecciones cortas y un quiz para comprobar lo aprendido.
      </p>
      <ul className="course-grid">
        {courses.map((course, index) => {
          const key = `${course.subjectSlug}/${course.slug}`;
          return (
            <li key={key} style={{ "--i": index } as CSSProperties}>
              <Link className="spotlight course-card" href={`/cursos/${course.slug}`}>
                <CourseArt kind={course.art} label={course.title} />
                <div className="course-card-heading">
                  <h3>{course.title}</h3>
                  {completed.has(key) && <span className="course-card-status">Completado</span>}
                </div>
                <p>{course.description}</p>
                <small>{course.level} · {course.lessonCount} lecciones · {course.duration}</small>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
