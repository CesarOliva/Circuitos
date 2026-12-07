import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { content } from "@/content";
import Playground from "@/components/playground";
import { signedInUserId } from "@/lib/account-session";
import { isProjectId, openSavedProject } from "@/lib/saved-projects";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = {
  title: "Simulador",
  description: "Arma un circuito, conecta sus componentes y observa qué ocurre.",
};

export default async function SimuladorPage({ searchParams }: PageProps<"/simulador">) {
  const [courses, userId, { proyecto }] = await Promise.all([content.listCourses(), signedInUserId(), searchParams]);
  let project = null;
  if (proyecto !== undefined) {
    if (!userId) redirect("/iniciar-sesion");
    if (!isProjectId(proyecto)) notFound();
    project = await openSavedProject(userId, proyecto);
    if (!project) notFound();
  }

  return <Playground key={project?.id ?? "new"} courses={courses} signedIn={Boolean(userId)} project={project} />;
}
