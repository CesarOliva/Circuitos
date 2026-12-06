import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { content } from "@/content";
import { CourseArt } from "@/components/cursos/course-art";
import { FavoriteButton } from "@/components/cursos/favorite-button";
import { signedInAccount } from "@/lib/account-session";
import { courseFavorites } from "@/lib/course-favorites";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = {
  title: "Cursos",
  description: "Cursos cortos por asignatura, con lecciones y un quiz al final de cada una.",
};

export default async function CursosPage({ searchParams }: PageProps<"/cursos">) {
  const onlyFavorites = (await searchParams).vista === "favoritos";
  const [courses, account] = await Promise.all([content.listCourses(), signedInAccount()]);
  const favorites = account ? await courseFavorites(account.id) : new Set<string>();
  const listed = onlyFavorites ? courses.filter(course => favorites.has(`${course.subjectSlug}/${course.slug}`)) : courses;

  return (
    <main className="edu edu-courses">
      <p className="edu-eyebrow">Aprende por asignatura</p>
      <h1>Cursos</h1>
      <p className="edu-lead">
        Elige un curso. Cada uno tiene lecciones cortas y un quiz para comprobar lo aprendido.
      </p>
      <nav className="course-saved-nav" aria-label="Vistas de cursos">
        <Link className="course-favorite-button" href="/cursos" aria-current={!onlyFavorites ? "page" : undefined}>Todos los cursos</Link>
        <Link className="course-favorite-button" href="/cursos?vista=favoritos" aria-current={onlyFavorites ? "page" : undefined}>Favoritos</Link>
      </nav>
      {onlyFavorites && !account && <p><Link className="edu-back" href="/iniciar-sesion">Inicia sesión para ver tus favoritos</Link></p>}
      {onlyFavorites && account && !listed.length && <p>Aún no tienes cursos favoritos.</p>}
      <ul className="course-grid">
        {listed.map((course, index) => (
          <li key={`${course.subjectSlug}/${course.slug}`} style={{ "--i": index } as CSSProperties }>
            <Link className="spotlight course-card" href={`/cursos/${course.slug}`}>
              <CourseArt kind={course.art} label={course.title} />
              <h3>{course.title}</h3>
              <p>{course.description}</p>
              <small>
                {course.level} · {course.lessonCount} lecciones · {course.duration}
              </small>
            </Link>
            {account && <FavoriteButton subject={course.subjectSlug} course={course.slug} favorite={favorites.has(`${course.subjectSlug}/${course.slug}`)} />}
          </li>
        ))}
      </ul>
    </main>
  );
}
