"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { saveProject } from "@/app/simulador/project-actions";
import type { OpenedProject, SavedCircuit } from "./playground-circuit";

export function ProjectSave({ circuito, project, signedIn, importing }: {
  circuito: SavedCircuit;
  project: OpenedProject | null;
  signedIn: boolean;
  importing: boolean;
}) {
  const [nombre, setNombre] = useState(project?.nombre ?? "");
  const [open, setOpen] = useState(false);
  const formId = useId();
  const [state, action, pending] = useActionState(saveProject, {
    id: project?.id ?? null,
    message: "",
  });

  return (
    <div className="project-save">
      <button
        className="project-save-trigger"
        type="button"
        aria-expanded={open}
        aria-controls={formId}
        onClick={() => setOpen(value => !value)}
      >
        Guardar proyecto
      </button>
      <form id={formId} className="project-save-form" action={action} hidden={!open}>
        <input type="hidden" name="circuito" value={JSON.stringify(circuito)} />
        <label>
          Nombre del proyecto
          <input name="nombre" value={nombre} onChange={event => setNombre(event.target.value)} maxLength={120} required />
        </label>
        {(state.needsLogin || (!signedIn && !state.id)) && (
          <Link href="/iniciar-sesion" target="_blank" rel="noopener">Iniciar sesión en otra pestaña</Link>
        )}
        <button className="run-button" type="submit" disabled={pending || importing}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
        {state.message && <p role="status">{state.message}</p>}
        {state.id && <Link href="/perfil">Ver circuitos guardados</Link>}
      </form>
    </div>
  );
}
