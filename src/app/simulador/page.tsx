import type { Metadata } from "next";
import { content } from "@/content";
import Playground from "@/components/playground";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = {
  title: "Simulador",
  description: "Arma un circuito, conecta sus componentes y observa qué ocurre.",
};

export default async function SimuladorPage() {
  const courses = await content.listCourses();

  return <Playground courses={courses} />;
}
