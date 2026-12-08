"use server";

import { redirect } from "next/navigation";
import { accountDb } from "@/lib/account-db";
import { clearSessionCookie, revokeCurrentSession, signedInUserId } from "@/lib/account-session";

export async function logout() {
  try {
    await revokeCurrentSession();
  } catch (error) {
    console.error("Error al cerrar sesión", error instanceof Error ? error.name : "Error");
    return "No se pudo cerrar sesión. Intenta de nuevo.";
  }
  redirect("/iniciar-sesion");
}

export async function deleteAccount(_previous: string | null, formData: FormData) {
  const userId = await signedInUserId();
  if (!userId) redirect("/iniciar-sesion");
  if (formData.get("confirmar") !== "si") return "Confirma que quieres eliminar tu cuenta.";

  try {
    await accountDb().execute("DELETE FROM usuarios WHERE id = CAST(? AS UNSIGNED)", [userId]);
  } catch (error) {
    console.error("Error al eliminar la cuenta", error instanceof Error ? error.name : "Error");
    return "No se pudo eliminar la cuenta. Intenta de nuevo.";
  }

  await clearSessionCookie();
  redirect("/");
}
