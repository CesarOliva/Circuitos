import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signedInEmail } from "@/lib/account-session";
import { RegistrationForm } from "./registration-form";
import "@/components/cursos/cursos.css";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function CrearCuentaPage() {
  if (await signedInEmail()) redirect("/");

  return (
    <main className="edu">
      <RegistrationForm />
    </main>
  );
}
