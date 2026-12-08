import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CourseArt } from "@/components/cursos/course-art";
import { content } from "@/content";
import { accountProfile } from "@/lib/account-profile";
import { signedInUserId } from "@/lib/account-session";
import { completedCourses } from "@/lib/course-progress";
import { savedProjects } from "@/lib/saved-projects";
import { DeleteAccountForm, LogoutForm, ProfileEditor } from "./profile-actions";
import { ProjectPreview } from "./project-preview";
import "./profile.css";

export const metadata: Metadata = { title: "Perfil" };

const dateFormat = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium" });

export default async function ProfilePage() {
  const userId = await signedInUserId();
  if (!userId) redirect("/iniciar-sesion");

  const [account, projects, completions, courses] = await Promise.all([
    accountProfile(userId),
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
          <h1>Mi perfil</h1>
          <p>Personaliza tu cuenta y consulta tu actividad.</p>
        </div>
        <LogoutForm />
      </header>

      <ProfileEditor {...account} />

      <div className="profile-collections">
        <section className="profile-activity" aria-labelledby="profile-projects">
          <header className="profile-activity-heading">
            <h2 id="profile-projects">Circuitos guardados</h2>
            <span className="profile-activity-count">{projects.length}</span>
          </header>
          {projects.length ? (
            <ul className="profile-activity-list">
              {projects.map(project => (
                <li key={project.id}>
                  <Link className="profile-activity-row" href={`/simulador?proyecto=${project.id}`}>
                    <span className="profile-activity-thumbnail profile-project-thumbnail">
                      <ProjectPreview parts={project.parts} />
                    </span>
                    <span className="profile-activity-details">
                      <strong>{project.nombre}</strong>
                      <time dateTime={project.actualizado_en.toISOString()}>{dateFormat.format(project.actualizado_en)}</time>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="profile-activity-empty">
              <span className="profile-activity-thumbnail profile-project-thumbnail"><ProjectPreview parts={[]} /></span>
              <p>Tus circuitos guardados aparecerán aquí.</p>
            </div>
          )}
          <Link className="profile-activity-link" href="/simulador">Abrir simulador</Link>
        </section>

        <section className="profile-activity" aria-labelledby="profile-courses">
          <header className="profile-activity-heading">
            <h2 id="profile-courses">Cursos completados</h2>
            <span className="profile-activity-count">{completions.length}</span>
          </header>
          {completions.length ? (
            <ul className="profile-activity-list">
              {completions.map(row => {
                const key = `${row.asignatura_slug}/${row.curso_slug}`;
                const course = catalog.get(key);
                const details = (
                  <>
                    <span className="profile-activity-thumbnail">
                      <CourseArt kind={course?.art} label={course?.title ?? row.curso_slug} />
                    </span>
                    <span className="profile-activity-details">
                      <strong>{course?.title ?? row.curso_slug}</strong>
                      <span className="profile-course-status">Completado</span>
                      <time dateTime={row.completado_en.toISOString()}>{dateFormat.format(row.completado_en)}</time>
                    </span>
                  </>
                );
                return (
                  <li key={key}>
                    {course ? (
                      <Link className="profile-activity-row" href={`/cursos/${course.slug}`}>{details}</Link>
                    ) : (
                      <div className="profile-activity-row">{details}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="profile-activity-empty">
              <span className="profile-activity-thumbnail"><CourseArt kind="analysis" /></span>
              <p>Tus cursos aparecerán aquí al completarlos.</p>
            </div>
          )}
          <Link className="profile-activity-link" href="/cursos">Explorar cursos</Link>
        </section>
      </div>

      <DeleteAccountForm />
    </main>
  );
}
