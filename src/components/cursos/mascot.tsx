"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Course } from "@/content";
import { replyTo } from "./assistant";
import type { CircuitDraft } from "./circuit-draft";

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
    kind?: string;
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

const GREETING = "\u00a1Hola! Soy Chip, tu tutor de electr\u00f3nica. Preg\u00fantame tus dudas o elige un curso para empezar.";

function isCircuitAuthoringRequest(text: string) {
  return /\b(?:arma\w*|constru\w*|monta\w*|conect\w*|agrega\w*|añad\w*|pon\w*|prend\w*|enciend\w*|haz\w*|crea\w*)\b/i.test(text)
    && /\b(circuitos?|componentes?|partes|leds?|luces?|motor(?:es)?|buzzer|resistencias?|resistores?|resistor|diodos?|capacitor(?:es)?|inductores?|potenci[oó]metros?|sensores?|protoboard|baterías?|fuentes?|pulsador(?:es)?|botones?|interruptores?|switch(?:es)?|transistor(?:es)?|npn|pnp|mosfet|arduino|esp32|dc)\b/i.test(text);
}

function isCircuitCheckRequest(text: string) {
  const normalized = text.normalize("NFD").replace(/\p{M}/gu, "");
  return /^[¿¡]?\s*(?:(?:puedes|podrias)\s+)?(?:identif\w*|revis\w*|diagnostic\w*|compru?eb\w*|verific\w*|analiz\w*)\b/i.test(normalized)
    || /\b(?:que\s+componente\s+(?:es|tengo|esta)|estado\s+de(?:l|\s+(?:la|mi))|se\s+quemo|no\s+(?:funciona|enciende|prende|gira|suena))\b/i.test(normalized);
}

function describeCircuitObservations(simulation: ProjectCircuit["simulation"]) {
  if (!simulation?.observations.length) return "";
  return `Comprobación del simulador\n${simulation.observations.map(observation => `- ${observation}`).join("\n")}`;
}

function isCircuitDraftResponse(value: unknown): value is { draft: CircuitDraft; explanation: string } {
  return !!value && typeof value === "object"
    && "draft" in value && !!value.draft && typeof value.draft === "object"
    && "components" in value.draft && Array.isArray(value.draft.components)
    && "connections" in value.draft && Array.isArray(value.draft.connections)
    && "explanation" in value && typeof value.explanation === "string";
}

function describeDraft(draft: CircuitDraft) {
  const names: Record<string, string> = {
    battery: "batería", resistor: "resistencia", led: "LED", diode: "diodo", capacitor: "capacitor",
    inductor: "inductor", switch: "interruptor", "push-button": "botón", potentiometer: "potenciómetro",
    ldr: "fotorresistencia", ultrasonic: "sensor ultrasónico", "dc-motor": "motor DC",
    "active-buzzer": "buzzer", transistor: "transistor", microchip: "microchip",
    "arduino-uno-r3": "Arduino Uno", "esp32-devkit-v1": "ESP32",
  };
  return draft.components.map((component) => {
    if (component.kind === "transistor") return `transistor ${component.polarity} (β ${component.value})`;
    const unit = component.kind === "battery" || component.kind === "dc-motor" ? " V"
      : component.kind === "resistor" ? " Ω"
        : component.kind === "capacitor" ? " µF"
          : component.kind === "potentiometer" ? " kΩ" : "";
    const value = component.value === undefined ? "" : ` (${component.value}${unit})`;
    return `${names[component.kind] ?? component.kind}${value}`;
  }).join(", ");
}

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
  selectedComponentId,
  onCheckCircuit,
  onApplyCircuitDraft,
}: {
  courses: Course[];
  circuit?: ProjectCircuit;
  components?: string[];
  connections?: CircuitConnection[];
  selectedComponentId?: string;
  onCheckCircuit?: () => NonNullable<ProjectCircuit["simulation"]>;
  onApplyCircuitDraft?: (draft: CircuitDraft) => { ok: boolean; message?: string };
}) {
  const availableComponents = circuit ? circuit.components.map((component) => component.name) : components;
  const availableConnections = circuit?.connections ?? connections;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{
    from: "bot",
    text: circuit === undefined && components === undefined
      ? GREETING
      : "¡Hola! Soy Chip. Puedo ayudarte a armar un circuito y revisar los componentes de tu área de trabajo.",
  }]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [suggestedProjects, setSuggestedProjects] = useState<SuggestedProjectsCache | null>(null);
  const logRef = useRef<HTMLOListElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const hasOpened = useRef(false);
  const pendingRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, thinking, open]);

  useEffect(() => {
    if (open) {
      hasOpened.current = true;
      closeRef.current?.focus();
    } else if (hasOpened.current) {
      launcherRef.current?.focus();
    }
  }, [open]);

  function clearChat() {
    pendingRequest.current?.abort();
    pendingRequest.current = null;
    setThinking(false);
    setDraft("");
    setMessages((current) => current.slice(0, 1));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || pendingRequest.current) return;
    if (circuit && isCircuitCheckRequest(text)) {
      const selected = circuit.components.find(component => component.id === selectedComponentId);
      const names = (selected ? [selected] : circuit.components)
        .map(({ id, name, value }) => `${name} (${id}${value ? `, ${value}` : ""})`);
      const simulation = names.length ? onCheckCircuit?.() ?? circuit.simulation : null;
      const reply = names.length
        ? [
          `Encontré ${names.join(", ")} en el área de trabajo.`,
          describeCircuitObservations(simulation) || (simulation?.success ? "La comprobación no detectó fallos." : ""),
        ].filter(Boolean).join("\n\n")
        : "Coloca un componente en el área de trabajo para que pueda identificarlo.";
      setDraft("");
      setMessages((current) => [...current, { from: "user", text }, { from: "bot", text: reply }]);
      return;
    }
    const authoring = isCircuitAuthoringRequest(text);
    const controller = new AbortController();
    pendingRequest.current = controller;
    const { signal } = controller;
    setDraft("");
    setMessages((current) => [...current, { from: "user", text }]);
    setThinking(true);
    try {
      if (authoring) {
        if (!onApplyCircuitDraft) {
          setMessages((current) => [...current, { from: "bot", text: "Para armarlo, abre el playground del simulador y pídemelo allí." }]);
          return;
        }
        const response = await fetch("/api/circuits/draft", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request: text, existingCircuit: circuit }),
        });
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("El servidor devolvió una respuesta inválida.");
        }
        if (signal.aborted) return;
        if (response.status === 422) {
          setMessages((current) => [...current, { from: "bot", text: getApiError(payload) }]);
          return;
        }
        if (!response.ok) throw new Error(getApiError(payload));
        if (!isCircuitDraftResponse(payload)) throw new Error("Chip devolvió un montaje con formato inválido.");
        const applied = onApplyCircuitDraft(payload.draft);
        const reply = applied.ok
          ? `${payload.explanation}\n\nAgregué al playground: ${describeDraft(payload.draft)}.`
          : applied.message ?? "No pude aplicar el montaje. El circuito no cambió.";
        setMessages((current) => [...current, { from: "bot", text: reply }]);
      } else {
        const reply = await replyTo(text, signal);
        if (!signal.aborted) setMessages((current) => [...current, { from: "bot", text: reply }]);
      }
    } catch (error) {
      if (signal.aborted) return;
      const detail = error instanceof TypeError
        ? "No pude contactar con Chip. Comprueba que Ollama esté ejecutándose e inténtalo de nuevo."
        : error instanceof Error ? error.message : "Ocurrió un error inesperado.";
      const prefix = authoring ? "No pude armar ese circuito." : "No pude responder ahora.";
      setMessages((current) => [...current, { from: "bot", text: `${prefix} ${detail}` }]);
    } finally {
      if (!signal.aborted) {
        pendingRequest.current = null;
        setThinking(false);
      }
    }
  }

  async function handleProjectAction(action: "identify" | "errors") {
    if (pendingRequest.current || (circuit === undefined && components === undefined)) return;
    const actionLabel = action === "identify" ? "Identificar mi proyecto" : "Errores probables";
    setMessages((current) => [...current, { from: "user", text: actionLabel }]);
    if (!availableComponents?.length) {
      setMessages((current) => [...current, {
        from: "bot",
        text: "Agrega al menos un componente electrónico al área de trabajo antes de pedir sugerencias.",
      }]);
      return;
    }

    const controller = new AbortController();
    pendingRequest.current = controller;
    const { signal } = controller;
    setThinking(true);
    let observations = "";
    let reply: string;
    try {
      const requestCircuit = circuit ? { ...circuit, simulation: onCheckCircuit?.() ?? circuit.simulation } : {
        components: (availableComponents ?? []).map((name) => ({
          id: name,
          name,
          pins: [],
        })),
        connections: availableConnections,
        simulation: null,
      };
      observations = describeCircuitObservations(requestCircuit.simulation);
      if (action === "errors" && observations) {
        setMessages((current) => [...current, { from: "bot", text: observations }]);
      }
      const circuitKey = JSON.stringify(requestCircuit);
      let projects = suggestedProjects?.circuitKey === circuitKey ? suggestedProjects.projects : null;
      if (!projects) {
        const response = await fetch("/api/projects/suggest", {
          method: "POST",
          signal,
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
        if (signal.aborted) return;
        projects = payload.projects;
        setSuggestedProjects({ circuitKey, projects });
      }

      reply = action === "identify"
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
    } catch (error) {
      if (signal.aborted) return;
      const actionDescription = action === "identify" ? "identificar proyectos" : "consultar errores probables";
      const detail = error instanceof TypeError
        ? "No se pudo contactar con la API de proyectos. Comprueba que la aplicación esté ejecutándose e inténtalo de nuevo."
        : error instanceof Error ? error.message : "Ocurrió un error inesperado.";
      reply = `No pude ${actionDescription}. ${detail}`;
    } finally {
      if (!signal.aborted) {
        pendingRequest.current = null;
        setThinking(false);
      }
    }
    const text = action === "identify" && observations ? `${reply}\n\n${observations}` : reply;
    setMessages((current) => [...current, { from: "bot", text }]);
  }

  return (
    <div className="mascot">
      {open && (
        <section className="mascot-panel" aria-label="Asistente Chip">
          <header className="mascot-head">
            <div className="mascot-title">
              <strong>Chip</strong>
              <span>{onApplyCircuitDraft ? "Asistente de circuitos" : circuit === undefined && components === undefined ? "Tutor de electr\u00f3nica" : "Asistente de proyectos"}</span>
            </div>
            <div className="mascot-controls">
              <button type="button" aria-label="Borrar chat" title="Borrar chat" onClick={clearChat}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6m4-6v6" />
                </svg>
              </button>
              <button ref={closeRef} type="button" aria-label="Cerrar chat" title="Cerrar chat" onClick={() => setOpen(false)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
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
              onChange={(event) => setDraft(event.target.value)}              placeholder={onApplyCircuitDraft ? "Pide un circuito o escribe tu pregunta..." : "Pregunta sobre electr\u00f3nica..."}
              aria-label="Escribe tu pregunta"
            />
            <button type="submit" disabled={thinking}>Enviar</button>
          </form>
        </section>
      )}
      <button
        ref={launcherRef}
        type="button"
        className="mascot-face"
        hidden={open}
        aria-expanded={open}
        aria-label="Abrir el asistente Chip"
        onClick={() => setOpen(true)}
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
