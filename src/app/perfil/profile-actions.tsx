"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { ProfileAvatar } from "@/components/site/profile-avatar";
import { profileAvatars, type ProfileAvatarId } from "@/lib/profile-avatars";
import { deleteAccount, logout, updateProfile } from "./actions";

export function ProfileEditor({ name, surname, email, avatar }: {
  name: string;
  surname: string;
  email: string;
  avatar: ProfileAvatarId;
}) {
  const [nameDraft, setNameDraft] = useState(name);
  const [surnameDraft, setSurnameDraft] = useState(surname);
  const [editingDetails, setEditingDetails] = useState(false);
  const [result, action, pending] = useActionState(async (previous: Parameters<typeof updateProfile>[0], data: FormData) => {
    const next = await updateProfile(previous, data);
    if (data.has("nombre") && next.kind === "saved") setEditingDetails(false);
    return next;
  }, null);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingDetails) nameInput.current?.focus();
  }, [editingDetails]);

  return (
    <form className="profile-editor" action={formData => {
      if (editingDetails) action(formData);
    }}>
      <fieldset disabled={pending}>
        <div className="profile-identity">
          <ProfileAvatar id={avatar} size={88} />
          <h2>{[name, surname].filter(Boolean).join(" ")}</h2>
          <p>{email}</p>
          <div className="profile-avatar-picker">
            <p id="profile-avatar-label">Elige tu avatar</p>
            <div className="profile-avatar-options" role="group" aria-labelledby="profile-avatar-label">
              {profileAvatars.map(option => (
                <button key={option.id} className="profile-avatar-option" type="button"
                  aria-label={option.label} title={option.label} aria-pressed={option.id === avatar}
                  onClick={() => {
                    if (option.id === avatar) return;
                    const data = new FormData();
                    data.set("avatar", option.id);
                    startTransition(() => action(data));
                  }}>
                  <ProfileAvatar id={option.id} size={38} />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="profile-fields">
          <div className="profile-section-heading profile-fields-heading">
            <h2>Datos personales</h2>
            <button className="profile-button" type="button" aria-controls="profile-name profile-surname" onClick={() => {
              setNameDraft(name);
              setSurnameDraft(surname);
              setEditingDetails(!editingDetails);
            }}>{editingDetails ? "Cancelar edición" : "Editar datos"}</button>
          </div>
          <label>
            Nombre
            <input id="profile-name" ref={nameInput} name={editingDetails ? "nombre" : undefined} autoComplete="given-name"
              value={editingDetails ? nameDraft : name} onChange={event => setNameDraft(event.target.value)}
              readOnly={!editingDetails} maxLength={120} required={editingDetails} />
          </label>
          <label>
            Apellido
            <input id="profile-surname" name={editingDetails ? "apellido" : undefined} autoComplete="family-name"
              value={editingDetails ? surnameDraft : surname} onChange={event => setSurnameDraft(event.target.value)}
              readOnly={!editingDetails} maxLength={120} />
          </label>
          <div className="profile-editor-footer">
            {editingDetails && <button className="profile-button profile-save" type="submit">Guardar cambios</button>}
            {pending ? <p role="status">Guardando…</p> : result && <p role={result.kind === "error" ? "alert" : "status"}>{result.message}</p>}
          </div>
        </div>
      </fieldset>
    </form>
  );
}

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
