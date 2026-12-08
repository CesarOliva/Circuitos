"use client";

import { useActionState } from "react";
import { deleteAccount, logout } from "./actions";

export function LogoutForm() {
  const [error, action, pending] = useActionState(logout, null);
  return (
    <form className="profile-logout" action={action}>
      <button className="profile-button" type="submit" disabled={pending}>
        {pending ? "Cerrando sesión…" : "Cerrar sesión"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function DeleteAccountForm() {
  const [error, action, pending] = useActionState(deleteAccount, null);
  return (
    <details className="profile-delete">
      <summary className="profile-button">Eliminar cuenta</summary>
      <form action={action}>
        <p>Al eliminar tu cuenta se borran tus circuitos, tu avance y todas tus sesiones de forma permanente.</p>
        <label><input type="checkbox" name="confirmar" value="si" required /> Confirmo que quiero eliminar mi cuenta</label>
        <button className="profile-button" type="submit" disabled={pending}>
          {pending ? "Eliminando cuenta…" : "Eliminar cuenta definitivamente"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
