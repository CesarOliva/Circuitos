"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { accountDb } from "@/lib/account-db";
import { clearSessionCookie, revokeCurrentSession, signedInUserId } from "@/lib/account-session";
import { findProfileAvatar } from "@/lib/profile-avatars";

type ProfileResult = { kind: "error" | "saved"; message: string };

export async function updateProfile(_previous: ProfileResult | null, formData: FormData): Promise<ProfileResult> {
  const userId = await signedInUserId();
  if (!userId) redirect("/iniciar-sesion");

  const name = formData.get("nombre");
  if (name !== null && (typeof name !== "string" || !name.trim() || name.trim().length > 120)) {
    return { kind: "error", message: "Escribe un nombre de hasta 120 caracteres." };
  }
  const surname = formData.get("apellido");
  if (surname !== null && (typeof surname !== "string" || surname.trim().length > 120)) {
    return { kind: "error", message: "Escribe un apellido de hasta 120 caracteres." };
  }

  const avatarInput = formData.get("avatar");
  const avatar = findProfileAvatar(avatarInput);
  if ((avatarInput !== null && !avatar) || (name === null && surname === null && !avatar)) {
    return { kind: "error", message: "Elige uno de los cinco avatares." };
  }

  try {
    await accountDb().execute(
      "UPDATE usuarios SET nombre = COALESCE(?, nombre), apellido = COALESCE(?, apellido), avatar_perfil = COALESCE(?, avatar_perfil) WHERE id = CAST(? AS UNSIGNED)",
      [name?.trim() ?? null, surname?.trim() ?? null, avatar?.id ?? null, userId],
    );
  } catch (error) {
    console.error("Error al actualizar el perfil", error instanceof Error ? error.name : "Error");
    return { kind: "error", message: "No se pudieron guardar tus cambios. Intenta de nuevo." };
  }

  refresh();
  return { kind: "saved", message: avatar ? "Avatar guardado." : "Datos guardados." };
}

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
