"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Course } from "@/content";
import { replyTo } from "./assistant";

interface Message {
  from: "bot" | "user";
  text: string;
}

interface SuggestedProject {
  name: string;
  reason: string;
  likely_failures: string[];
}

interface SuggestedProjectsCache {
  circuitKey: string;
  projects: SuggestedProject[];
}

type TerminalRef = { componentId: string; terminalId: string };
type CircuitConnection = { from: TerminalRef; to: TerminalRef };

export interface ProjectCircuit {
  components: {
    id: string;
    name: string;
    pins: { id: string; name?: string }[];
    value?: string;
    on?: boolean;
    position?: number;
    polarity?: string;
    detectedFromPhoto?: boolean;
  }[];
  connections: CircuitConnection[];
  approximateImport?: boolean;
  simulation: {
    success: boolean;
    observations: string[];
    readings: { componentId: string; voltage: number; current: number }[];
  } | null;
}

const GREETING = "¡Hola! Soy Chip, tu asistente de cursos. Pronto podré responder tus dudas con IA. Por ahora, elige un curso o escribe tu pregunta.";

function isSuggestedProject(value: unknown): value is SuggestedProject {
  return !!value && typeof value === "object"
    && "name" in value && typeof value.name === "string" && value.name.trim().length > 0
    && "reason" in value && typeof value.reason === "string" && value.reason.trim().length > 0
    && "likely_failures" in value && Array.isArray(value.likely_failures)
    && value.likely_failures.length > 0 && value.likely_failures.every((failure: unknown) => typeof failure === "string");
}

function isProjectsResponse(value: unknown): value is { projects: SuggestedProject[] } {
  return !!value && typeof value === "object" && "projects" in value
    && Array.isArray(value.projects) && value.projects.length <= 3
    && value.projects.every(isSuggestedProject);
}

function getApiError(value: unknown) {
  return value && typeof value === "object" && "error" in value && typeof value.error === "string"
    ? value.error
    : "El servicio no pudo procesar la solicitud.";
}

// Mascota flotante con chat. Las respuestas salen de replyTo (ver assistant.ts).
export function Mascot({
  courses,
  circuit,
  components,
  connections = [],
}: {
  courses: Course[];
  circuit?: ProjectCircuit;
  components?: string[];
  connections?: CircuitConnection[];
}) {
  const availableComponents = circuit ? circuit.components.map((component) => component.name) : components;
  const availableConnections = circuit?.connections ?? connections;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{
    from: "bot",
    text: circuit === undefined && components === undefined
      ? GREETING
      : "¡Hola! Soy Chip. Puedo identificar proyectos y sus errores probables usando los componentes de tu área de trabajo.",
  }]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [suggestedProjects, setSuggestedProjects] = useState<SuggestedProjectsCache | null>(null);
  const logRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, thinking, open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || thinking) return;
    setDraft("");
    setMessages((current) => [...current, { from: "user", text }]);
    setThinking(true);
    const reply = await replyTo(text);
    setMessages((current) => [...current, { from: "bot", text: reply }]);
    setThinking(false);
  }

  async function handleProjectAction(action: "identify" | "errors") {
    if (thinking || (circuit === undefined && components === undefined)) return;
    const actionLabel = action === "identify" ? "Identificar mi proyecto" : "Errores probables";
    setMessages((current) => [...current, { from: "user", text: actionLabel }]);
    if (!availableComponents?.length) {
      setMessages((current) => [...current, {
        from: "bot",
        text: "Agrega al menos un componente electrónico al área de trabajo antes de pedir sugerencias.",
      }]);
      return;
    }

    setThinking(true);
    try {
      const requestCircuit = circuit ?? {
        components: (availableComponents ?? []).map((name) => ({
          id: name,
          name,
          pins: [],
        })),
        connections: availableConnections,
        simulation: null,
      };
      const circuitKey = JSON.stringify(requestCircuit);
      let projects = suggestedProjects?.circuitKey === circuitKey ? suggestedProjects.projects : null;
      if (!projects) {
        const response = await fetch("/api/projects/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestCircuit),
        });
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("El servidor devolvió una respuesta inválida.");
        }

        if (!response.ok) throw new Error(getApiError(payload));
        if (!isProjectsResponse(payload)) throw new Error("El servidor devolvió sugerencias con formato inválido.");
        projects = payload.projects;
        setSuggestedProjects({ circuitKey, projects });
      }

      const reply = action === "identify"
        ? projects.length
          ? `Proyectos que probablemente estás armando:\n\n${projects.map((project, index) =>
            `${index + 1}. ${project.name}\n${project.reason}`,
          ).join("\n\n")}`
          : "No identifico un proyecto probable con los componentes disponibles."
        : projects.length
          ? `Errores probables de los proyectos identificados:\n\n${projects.map((project) =>
            `${project.name}\n${project.likely_failures.map((failure) => `- ${failure}`).join("\n")}`,
          ).join("\n\n")}`
          : "No identifiqué un proyecto probable; no hay errores asociados que pueda mostrar.";
      setMessages((current) => [...current, { from: "bot", text: reply }]);
    } catch (error) {
      const actionDescription = action === "identify" ? "identificar proyectos" : "consultar errores probables";
      const detail = error instanceof TypeError
        ? "No se pudo contactar con la API de proyectos. Comprueba que la aplicación esté ejecutándose e inténtalo de nuevo."
        : error instanceof Error ? error.message : "Ocurrió un error inesperado.";
      setMessages((current) => [...current, { from: "bot", text: `No pude ${actionDescription}. ${detail}` }]);
    } finally {
      setThinking(false);
    }
  }

  return (
    <div className="mascot">
      {open && (
        <section className="mascot-panel" aria-label="Asistente Chip">
          <header className="mascot-head">
            <strong>Chip</strong>
            <span>{circuit === undefined && components === undefined ? "Asistente en preparación" : "Asistente de proyectos"}</span>
          </header>
          <ol ref={logRef} className="mascot-log" aria-live="polite">
            {messages.map((message, index) => (
              <li key={index} className={`mascot-msg mascot-msg-${message.from}`}>
                {message.text}
              </li>
            ))}
            {thinking && (
              <li className="mascot-msg mascot-msg-bot mascot-typing" aria-label="Chip está escribiendo">
                <span />
                <span />
                <span />
              </li>
            )}
          </ol>
          {circuit === undefined && components === undefined ? (
            <div className="mascot-links">
              {courses.map((course) => (
                <Link className="mascot-link" key={`${course.subjectSlug}/${course.slug}`} href={`/cursos/${course.slug}`}>
                  {course.title}
                </Link>
              ))}
            </div>
          ) : (
            <div className="mascot-actions">
              <button type="button" className="mascot-link" onClick={() => handleProjectAction("identify")} disabled={thinking}>
                Identificar mi proyecto
              </button>
              <button type="button" className="mascot-link" onClick={() => handleProjectAction("errors")} disabled={thinking}>
                Errores probables
              </button>
            </div>
          )}
          <form className="mascot-form" onSubmit={handleSubmit}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Pregunta sobre tus cursos…"
              aria-label="Escribe tu pregunta"
            />
            <button type="submit" disabled={thinking}>Enviar</button>
          </form>
        </section>
      )}
      <button
        type="button"
        className="mascot-face"
        aria-expanded={open}
        aria-label={open ? "Cerrar el asistente" : "Abrir el asistente Chip"}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <line className="mascot-antenna" x1="32" y1="10" x2="32" y2="16" />
          <circle className="mascot-antenna-tip" cx="32" cy="7" r="3.5" />
          <rect className="mascot-ear" x="4" y="28" width="6" height="12" rx="2" />
          <rect className="mascot-ear" x="54" y="28" width="6" height="12" rx="2" />
          <rect className="mascot-head-shape" x="10" y="16" width="44" height="40" rx="12" />
          <rect className="mascot-eye" x="20" y="28" width="7" height="10" rx="2" />
          <rect className="mascot-eye" x="37" y="28" width="7" height="10" rx="2" />
          <path className="mascot-mouth" d="M24 44 Q32 49 40 44" />
        </svg>
      </button>
    </div>
  );
}
