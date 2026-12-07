import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/site/auth-form";
import { signedInUserId } from "@/lib/account-session";
import "@/components/site/auth.css";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default async function LoginPage() {
  if (await signedInUserId()) redirect("/");

  return (
    <main className="auth-page">
      <AuthForm mode="login" />
    </main>
  );
}
