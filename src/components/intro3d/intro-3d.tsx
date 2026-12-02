"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { gsap } from "gsap";
import { BrandName } from "./brand";
import { markIntroPlayed } from "./played";
import { buildIntroTimeline, INTRO_MS, INTRO_SECONDS } from "./timeline";
import "./intro-3d.css";

/*
  Intro de Xirkuitree: el logotipo (isotipo + nombre) aparece sobre el fondo oscuro, 2000 ms exactos y luego un
  desvanecido de salida.

  Este módulo toca `window` al iniciar: impórtalo con next/dynamic y { ssr: false }
  (ver src/app/presentacion/presentacion-client.tsx).

  Si el sistema pide menos movimiento, el nombre aparece quieto un momento y sigue.
*/

type Phase = "playing" | "leaving";

type Props = {
  /** Se llama una sola vez, cuando la intro terminó (o se saltó) y ya se desvaneció. */
  onDone?: () => void;
  /** Duración del desvanecido final (ms), después de los 2000 ms de la intro. */
  exitMs?: number;
};

const STILL_HOLD_MS = 1100;

/**
 * `?cuadro=0.5` congela la intro en ese segundo (0–2): sirve para revisar un instante o sacar una
 * imagen fija para diapositivas. Sin el parámetro, la intro corre normal.
 */
function readFreeze(): number | null {
  const raw = new URLSearchParams(location.search).get("cuadro");
  if (raw === null) return null;
  const t = Number(raw);
  return Number.isFinite(t) ? Math.min(INTRO_SECONDS, Math.max(0, t)) : null;
}

export default function Intro3D({ onDone, exitMs = 280 }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const startedAt = useRef(0); // se fija al armar la línea de tiempo
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);

  // Este componente sólo se monta en el cliente (ssr: false): se puede leer el entorno al iniciar.
  const [still] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [freezeAt] = useState<number | null>(readFreeze);
  const [phase, setPhase] = useState<Phase>("playing");

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  // Ya salió en esta carga: Inicio no la repite (por ejemplo, al llegar desde /presentacion).
  useEffect(() => markIntroPlayed(), []);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    timeline.current?.progress(1);
    setPhase("leaving");
  }, []);

  /** Lleva la línea de tiempo al instante real. */
  const sync = useCallback(() => {
    const tl = timeline.current;
    if (!tl || finished.current) return;
    if (freezeAt !== null) {
      tl.time(freezeAt);
      return;
    }
    const t = (performance.now() - startedAt.current) / 1000;
    tl.time(Math.min(t, INTRO_SECONDS));
    if (t >= INTRO_SECONDS) finish();
  }, [finish, freezeAt]);

  // Línea de tiempo: se arma antes del primer pintado para que nada se vea fuera de su estado inicial.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const tl = buildIntroTimeline({
      brand: el.querySelector<HTMLElement>(".x3d-brand")!,
      markPaths: Array.from(el.querySelectorAll("[data-draw]")),
      markNodes: Array.from(el.querySelectorAll("[data-node]")),
      glow: Array.from(el.querySelectorAll("[data-glow]")),
      name: el.querySelector<HTMLElement>(".x3d-name"),
      letters: Array.from(el.querySelectorAll<HTMLElement>("[data-letter]")),
    });
    tl.time(0);
    timeline.current = tl;
    startedAt.current = performance.now();
    return () => {
      tl.kill();
      timeline.current = null;
    };
  }, []);

  // Reloj: un requestAnimationFrame que posiciona la línea de tiempo en cada cuadro.
  useEffect(() => {
    if (still) {
      timeline.current?.progress(1); // el nombre ya completo, sin movimiento
      const hold = setTimeout(finish, STILL_HOLD_MS);
      return () => clearTimeout(hold);
    }
    let frame = 0;
    const loop = () => {
      sync();
      if (!finished.current) frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    // Respaldo: si los cuadros se atrasan (pestaña en segundo plano), la intro termina igual a los 2000 ms.
    const deadline = freezeAt === null ? setTimeout(sync, INTRO_MS + 20) : undefined;
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
    };
  }, [still, sync, finish, freezeAt]);

  // Salida: tras el desvanecido se avisa al padre (por ejemplo, para quitar la intro de Inicio).
  useEffect(() => {
    if (phase !== "leaving") return;
    const done = setTimeout(() => onDoneRef.current?.(), exitMs);
    return () => clearTimeout(done);
  }, [phase, exitMs]);

  // Saltar con Escape.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [finish]);

  return (
    <div
      ref={root}
      className="x3d"
      data-phase={phase}
      style={{ "--x3d-exit": `${exitMs}ms` } as React.CSSProperties}
      role="presentation"
    >
      <div className="x3d-brand">
        <div className="x3d-wordmark">
          <BrandName className="x3d-name" mark />
        </div>
      </div>

      <button type="button" className="x3d-skip" onClick={finish}>
        Saltar intro <kbd>Esc</kbd>
      </button>
    </div>
  );
}
