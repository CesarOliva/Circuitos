import "server-only";

import type { RowDataPacket } from "mysql2/promise";
import { cache } from "react";
import { accountDb } from "./account-db";
import { findProfileAvatar, profileAvatars, type ProfileAvatarId } from "./profile-avatars";

const legacyAvatars = new Map<string, ProfileAvatarId>([
  ["chip", "retrato-1"],
  ["led", "retrato-2"],
  ["robot", "retrato-3"],
  ["rayo", "retrato-4"],
  ["osciloscopio", "retrato-5"],
]);

export const accountProfile = cache(async (userId: string) => {
  const [[row]] = await accountDb().execute<(RowDataPacket & { nombre: string; apellido: string | null; email: string; avatar_perfil: string | null })[]>(
    "SELECT nombre, apellido, email, avatar_perfil FROM usuarios WHERE id = CAST(? AS UNSIGNED)",
    [userId],
  );
  if (!row) return null;
  return {
    name: row.nombre,
    surname: row.apellido ?? "",
    email: row.email,
    avatar: findProfileAvatar(row.avatar_perfil)?.id ?? legacyAvatars.get(row.avatar_perfil ?? "") ?? profileAvatars[0].id,
  };
});
