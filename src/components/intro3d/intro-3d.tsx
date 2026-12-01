"use client";

import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { gsap } from "gsap";
import IntroScene, { type Quality } from "./scene";
import { BrandMark, BrandName } from "./brand";
import { markIntroPlayed } from "./played";
import { buildIntroTimeline, createIntroState, INTRO_MS, INTRO_SECONDS, type IntroState } from "./timeline";
import "./intro-3d.css";

/*
  Intro animada 3D de Xirkuitree: 3000 ms exactos y luego un desvanecido de salida.

  Este módulo toca `window` al iniciar: impórtalo con next/dynamic y { ssr: false }
  (ver src/app/presentacion/presentacion-client.tsx).

  Modos, elegidos una sola vez al montar:
    · "3d"    → escena WebGL completa (calidad alta o reducida según la pantalla y el equipo).
    · "lite"  → sin WebGL (o si falla): sólo el destello y la marca, con los mismos tiempos.
    · "still" → el sistema pide menos movimiento: la marca aparece quieta un momento y sigue.
*/

type Mode = "3d" | "lite" | "still";
type Phase = "waiting" | "playing" | "leaving";

type Props = {
  /** Se llama una sola vez, cuando la intro terminó (o se saltó) y ya se desvaneció. */
  onDone?: () => void;
  /** Duración del desvanecido final (ms), después de los 3000 ms de la intro. */
  exitMs?: number;
};

/** Margen máximo para que la escena compile sus shaders y pinte sus primeros cuadros. */
const READY_TIMEOUT_MS = 1800;
/** Si un cuadro de la escena tarda más que esto (≈ 8 fps), el equipo no puede con el 3D: modo "lite". */
const SLOW_FRAME_MS = 120;
const STILL_HOLD_MS = 1100;

/**
 * `?cuadro=1.5` congela la intro en ese segundo (0–3): sirve para revisar un instante o sacar una
 * imagen fija para diapositivas. Sin el parámetro, la intro corre normal.
 */
function readFreeze(): number | null {
  const raw = new URLSearchParams(location.search).get("cuadro");
  if (raw === null) return null;
  const t = Number(raw);
  return Number.isFinite(t) ? Math.min(INTRO_SECONDS, Math.max(0, t)) : null;
}

function detectMode(): Mode {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return "still";
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return "lite";
    // Sin GPU (render por software) la escena tarda segundos sólo en crearse y bloquea la página.
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // liberar el contexto de prueba
    if (/swiftshader|llvmpipe|software|basic render/i.test(renderer) && !new URLSearchParams(location.search).has("cuadro")) {
      return "lite";
    }
    return "3d";
  } catch {
    return "lite";
  }
}

function detectQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 8;
  const short = Math.min(innerWidth, innerHeight);
  return cores <= 4 || short < 640 ? "low" : "high";
}

/** Si WebGL falla al crear el contexto o compilar, la intro sigue en modo "lite". */
class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function Intro3D({ onDone, exitMs = 280 }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const state = useRef<IntroState>(createIntroState());
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const startedAt = useRef<number | null>(null);
  const finished = useRef(false);
  const onDoneRef = useRef(onDone);

  // Este componente sólo se monta en el cliente (ssr: false): se puede leer el entorno al iniciar.
  const [mode, setMode] = useState<Mode>(detectMode);
  const [quality] = useState<Quality>(detectQuality);
  const [freezeAt] = useState<number | null>(readFreeze);
  const [phase, setPhase] = useState<Phase>("waiting");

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

  /** Lleva la línea de tiempo al instante real. Idempotente: la llaman el bucle y la escena 3D. */
  const sync = useCallback(() => {
    const tl = timeline.current;
    if (!tl || startedAt.current === null || finished.current) return;
    if (freezeAt !== null) {
      tl.time(freezeAt);
      return;
    }
    const t = (performance.now() - startedAt.current) / 1000;
    tl.time(Math.min(t, INTRO_SECONDS));
    if (t >= INTRO_SECONDS) finish();
  }, [finish, freezeAt]);

  const start = useCallback(() => {
    if (startedAt.current !== null) return;
    startedAt.current = performance.now();
    setPhase("playing");
  }, []);

  const onSceneReady = useCallback(
    (frameMs: number) => {
      if (startedAt.current !== null) return;
      // Equipo lento: pasa a "lite" y el reloj arranca después, cuando ese modo ya se pintó.
      if (frameMs > SLOW_FRAME_MS && freezeAt === null) setMode("lite");
      else start();
    },
    [start, freezeAt],
  );

  // Línea de tiempo: se arma antes del primer pintado para que nada se vea fuera de su estado inicial.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const q = <T extends Element>(selector: string) => Array.from(el.querySelectorAll<T>(selector));
    const tl = buildIntroTimeline(state.current, {
      canvas: el.querySelector<HTMLElement>(".x3d-canvas"),
      flash: el.querySelector<HTMLElement>(".x3d-flash")!,
      brand: el.querySelector<HTMLElement>(".x3d-brand")!,
      markPaths: q("[data-draw]"),
      markNodes: q("[data-node]"),
      letters: q<HTMLElement>("[data-letter]"),
      sheen: el.querySelector<HTMLElement>(".x3d-sheen")!,
      tag: el.querySelector<HTMLElement>(".x3d-tag")!,
    });
    tl.time(0);
    timeline.current = tl;
    return () => {
      tl.kill();
      timeline.current = null;
    };
  }, []);

  // Reloj maestro: un requestAnimationFrame que posiciona la línea de tiempo en cada cuadro.
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      sync();
      if (!finished.current) frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [sync]);

  // Arranque según el modo.
  useEffect(() => {
    if (mode === "still") {
      timeline.current?.progress(1); // la marca ya completa, sin movimiento
      const hold = setTimeout(finish, STILL_HOLD_MS);
      return () => clearTimeout(hold);
    }
    if (mode === "lite") {
      start();
      return;
    }
    // 3D: arranca cuando la escena avisa que ya pintó. Si en READY_TIMEOUT_MS no logró ni 4 cuadros,
    // el equipo no puede con la escena: sigue en "lite" (con ?cuadro= se conserva el 3D para revisar).
    const fallback = setTimeout(() => {
      if (startedAt.current !== null) return; // la escena ya arrancó a tiempo
      if (freezeAt === null) setMode("lite"); // el reloj arranca en el efecto de "lite", ya sin lienzo
      else start();
    }, READY_TIMEOUT_MS);
    return () => clearTimeout(fallback);
  }, [mode, start, finish, freezeAt]);

  // Respaldo: si los cuadros se atrasan (pestaña en segundo plano, equipo lento), la intro termina igual a los 3000 ms.
  useEffect(() => {
    if (phase !== "playing" || freezeAt !== null) return;
    const elapsed = performance.now() - (startedAt.current ?? performance.now());
    const deadline = setTimeout(sync, Math.max(0, INTRO_MS - elapsed) + 20);
    return () => clearTimeout(deadline);
  }, [phase, freezeAt, sync]);

  // Salida: tras el desvanecido se avisa al padre (por ejemplo, para navegar a Inicio).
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
      data-mode={mode}
      style={{ "--x3d-exit": `${exitMs}ms` } as React.CSSProperties}
      role="presentation"
    >
      {mode === "3d" && phase !== "leaving" ? (
        <div className="x3d-canvas" aria-hidden="true">
          <SceneBoundary onError={() => setMode("lite")}>
            <IntroScene state={state} sync={sync} onReady={onSceneReady} quality={quality} />
          </SceneBoundary>
        </div>
      ) : null}

      <div className="x3d-flash" aria-hidden="true" />

      <div className="x3d-brand">
        <BrandMark className="x3d-mark" />
        <div className="x3d-wordmark">
          <BrandName className="x3d-name" />
          <span className="x3d-sheen" aria-hidden="true" />
        </div>
        <p className="x3d-tag">Simulación de circuitos · Identificación con IA</p>
      </div>

      <button type="button" className="x3d-skip" onClick={finish}>
        Saltar intro <kbd>Esc</kbd>
      </button>
    </div>
  );
}
