"use client";

import Link from "next/link";
import { useActionState } from "react";
import { register } from "./actions";

export function RegistrationForm() {
  const [error, action, pending] = useActionState(register, null);

  return (
    <form className="auth" action={action}>
      <h1>Crear cuenta</h1>
      <div className="auth-field">
        <label htmlFor="register-email">Correo electrónico</label>
        <input id="register-email" name="email" type="email" autoComplete="email" maxLength={254} required />
      </div>
      <div className="auth-field">
        <label htmlFor="register-password">Contraseña</label>
        <input id="register-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      </div>
      <button type="submit" className="auth-submit" disabled={pending}>
        {pending ? "Creando cuenta…" : "Crear cuenta"}
      </button>
      {error && !pending && <p className="auth-error" role="alert">{error}</p>}
      <p className="auth-foot"><Link href="/iniciar-sesion">Volver a iniciar sesión</Link></p>
    </form>
  );
}
