import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/site/auth-form";
import { signedInUserId } from "@/lib/account-session";
import "@/components/site/auth.css";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function RegisterPage() {
  if (await signedInUserId()) redirect("/");

  return (
    <main className="auth-page">
      <AuthForm mode="register" />
    </main>
  );
}
