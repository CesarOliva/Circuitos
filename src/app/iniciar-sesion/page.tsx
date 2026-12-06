import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/cursos/login-form";
import { signedInEmail } from "@/lib/account-session";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = {
  title: "Iniciar sesión",
  description: "Inicia sesión para guardar tu progreso en los cursos.",
};

export default async function IniciarSesionPage() {
  if (await signedInEmail()) redirect("/");

  return (
    <main className="edu">
      <LoginForm />
    </main>
  );
}
