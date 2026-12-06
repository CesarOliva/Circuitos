"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login } from "@/app/iniciar-sesion/actions";

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);

  return (
    <form className="auth" action={action}>
      <h1>Iniciar sesión</h1>

      <div className="auth-field">
        <label htmlFor="login-email">Correo electrónico</label>
        <input id="login-email" name="email" type="email" autoComplete="email" maxLength={254} required />
      </div>

      <div className="auth-field">
        <label htmlFor="login-password">Contraseña</label>
        <input id="login-password" name="password" type="password" autoComplete="current-password" maxLength={128} required />
      </div>

      <button type="submit" className="auth-submit" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </button>

      {error && !pending && <p className="auth-error" role="alert">{error}</p>}

      <p className="auth-foot">
        ¿No tienes cuenta? <Link href="/crear-cuenta">Crear cuenta</Link>
      </p>
    </form>
  );
}
