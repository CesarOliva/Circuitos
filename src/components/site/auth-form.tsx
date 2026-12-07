"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login, register } from "@/app/auth-actions";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const registering = mode === "register";
  const [error, action, pending] = useActionState(registering ? register : login, null);

  return (
    <form className="auth-form" action={action} aria-labelledby="auth-title">
      <h1 id="auth-title">{registering ? "Crear cuenta" : "Iniciar sesión"}</h1>

      {registering && (
        <label className="auth-field">
          Nombre
          <input name="nombre" autoComplete="name" maxLength={120} required />
        </label>
      )}

      <label className="auth-field">
        Correo electrónico
        <input name="email" type="email" autoComplete="username" maxLength={254} required />
      </label>

      <label className="auth-field">
        Contraseña
        <input
          name="password"
          type="password"
          autoComplete={registering ? "new-password" : "current-password"}
          minLength={registering ? 8 : undefined}
          maxLength={128}
          required
        />
      </label>

      {error && !pending && <p className="auth-error" role="alert">{error}</p>}

      <button className="auth-submit" type="submit" disabled={pending}>
        {registering ? (pending ? "Creando cuenta…" : "Crear cuenta") : (pending ? "Entrando…" : "Entrar")}
      </button>

      <p className="auth-link">
        {registering ? (
          <>¿Ya tienes cuenta? <Link href="/iniciar-sesion">Iniciar sesión</Link></>
        ) : (
          <>¿Aún no tienes cuenta? <Link href="/crear-cuenta">Crear cuenta</Link></>
        )}
      </p>
    </form>
  );
}
