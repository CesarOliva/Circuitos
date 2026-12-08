import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { RowDataPacket } from "mysql2/promise";
import { content } from "@/content";
import { accountDb } from "@/lib/account-db";
import { signedInUserId } from "@/lib/account-session";
import { completedCourses } from "@/lib/course-progress";
import { savedProjects } from "@/lib/saved-projects";
import { DeleteAccountForm, LogoutForm } from "./profile-actions";
import "./profile.css";

export const metadata: Metadata = { title: "Perfil" };

const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium" });

export default async function ProfilePage() {
  const userId = await signedInUserId();
  if (!userId) redirect("/iniciar-sesion");

  const [[[account]], projects, completions, courses] = await Promise.all([
    accountDb().execute<(RowDataPacket & { nombre: string; email: string })[]>(
      "SELECT nombre, email FROM usuarios WHERE id = CAST(? AS UNSIGNED)",
      [userId],
    ),
    savedProjects(userId),
    completedCourses(userId),
    content.listCourses(),
  ]);
  if (!account) redirect("/iniciar-sesion");

  const catalog = new Map(courses.map(course => [`${course.subjectSlug}/${course.slug}`, course]));

  return (
    <main className="profile-page">
      <header className="profile-header">
        <div>
          <h1>Perfil</h1>
          <p className="profile-name">{account.nombre}</p>
          <p>{account.email}</p>
        </div>
        <LogoutForm />
      </header>

      <div className="profile-grid">
        <section className="profile-section" aria-labelledby="profile-projects">
          <h2 id="profile-projects">Circuitos guardados</h2>
          {projects.length ? (
            <ul className="profile-list">
              {projects.map(project => (
                <li key={project.id}>
                  <Link href={`/simulador?proyecto=${project.id}`}>{project.nombre}</Link>
                  <time dateTime={project.actualizado_en.toISOString()}>{dateFormat.format(project.actualizado_en)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p>Todavía no tienes circuitos guardados. <Link href="/simulador">Abrir el simulador</Link></p>
          )}
        </section>

        <section className="profile-section" aria-labelledby="profile-courses">
          <h2 id="profile-courses">Cursos completados</h2>
          {completions.length ? (
            <ul className="profile-list">
              {completions.map(row => {
                const key = `${row.asignatura_slug}/${row.curso_slug}`;
                const course = catalog.get(key);
                return (
                  <li key={key}>
                    {course ? <Link href={`/cursos/${course.slug}`}>{course.title}</Link> : <strong>{row.curso_slug}</strong>}
                    <time dateTime={row.completado_en.toISOString()}>{dateFormat.format(row.completado_en)}</time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Todavía no tienes cursos completados. <Link href="/cursos">Explorar cursos</Link></p>
          )}
        </section>
      </div>

      <DeleteAccountForm />
    </main>
  );
}
