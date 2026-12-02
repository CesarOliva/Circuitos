import { gsap } from "gsap";

/*
  Línea de tiempo maestra de la intro (3000 ms exactos).

  Toda la animación —la escena 3D y las capas HTML— cuelga de UNA sola línea de tiempo GSAP en pausa.
  Nadie la reproduce con el reloj de GSAP: el bucle de la intro la posiciona en cada cuadro con
  `timeline.time(transcurrido)`, a partir de performance.now(). Así la duración no se estira cuando un
  cuadro tarda (GSAP suaviza el retraso por omisión) y la escena 3D y el texto nunca se desfasan.

  La escena 3D no se anima con GSAP directamente: GSAP mueve los números de `IntroState` y cada
  objeto 3D los lee en su useFrame. Las capas HTML sí las anima GSAP directamente.

    0.0 – 1.0  pistas luminosas que se dibujan desde fuera y chispas
    1.0 – 2.0  las pistas llegan al centro, un pulso de energía las recorre, acercamiento
    2.0 – 3.0  todo converge al centro, logotipo y nombre; la escena 3D se apaga limpia
*/

export const INTRO_SECONDS = 3;
export const INTRO_MS = INTRO_SECONDS * 1000;

export type IntroState = {
  /** 0–1 · tablero y polvo de fondo */
  bg: number;
  /** 0–1 · avance del dibujo de las pistas exteriores */
  reveal: number;
  /** 0–1 · chispas que recorren las pistas */
  sparks: number;
  /** −0.15–1.15 · posición del pulso de energía sobre las pistas exteriores (0 = borde, 1 = centro) */
  pulse: number;
  pulseAmp: number;
  /** 0–1 · recorrido de la cámara */
  cam: number;
  /** 0–1 · todo converge al centro */
  converge: number;
  /** 0–1 · núcleo de luz del chip */
  core: number;
  /** intensidad del bloom */
  bloom: number;
  /** 1–0 · opacidad global de la escena 3D */
  fade: number;
};

export function createIntroState(): IntroState {
  return {
    bg: 0,
    reveal: 0,
    sparks: 0,
    pulse: -0.15,
    pulseAmp: 0,
    cam: 0,
    converge: 0,
    core: 0,
    bloom: 0.9,
    fade: 1,
  };
}

export type IntroDom = {
  /** contenedor del lienzo 3D (puede faltar en los modos sin WebGL) */
  canvas: HTMLElement | null;
  brand: HTMLElement;
  markPaths: Element[];
  markNodes: Element[];
  letters: HTMLElement[];
};

export function buildIntroTimeline(S: IntroState, dom: IntroDom) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } });

  // ── 0.0 – 1.0 · energía: pistas, chispas y profundidad ──────────────────────────────
  tl.to(S, { bg: 1, duration: 0.55, ease: "power1.out" }, 0)
    .to(S, { reveal: 0.78, duration: 1.0, ease: "power1.inOut" }, 0)
    .to(S, { sparks: 1, duration: 0.6 }, 0.12)
    // La cámara no se detiene nunca: un solo recorrido continuo hasta el plano frontal del logo.
    .to(S, { cam: 1, duration: 2.6, ease: "power2.inOut" }, 0);

  // ── 1.0 – 2.0 · las pistas se cierran sobre el centro y un pulso de energía las recorre ─
  tl.to(S, { reveal: 1, duration: 0.45 }, 1.0)
    .to(S, { pulseAmp: 1, duration: 0.08 }, 1.2)
    .to(S, { pulse: 1.15, duration: 0.55, ease: "power1.in" }, 1.2)
    .to(S, { bloom: 1.5, duration: 0.25 }, 1.65);

  // ── 2.0 – 3.0 · convergencia y marca ───────────────────────────────────────────────
  tl.to(S, { converge: 1, duration: 0.4, ease: "power3.in" }, 2.0)
    .to(S, { bloom: 0.6, duration: 0.45 }, 2.0)
    .to(S, { fade: 0, duration: 0.24, ease: "power1.inOut" }, 2.38)
    // El lienzo 3D se apaga del todo: el final queda en el color exacto del fondo del sitio.
    .to(dom.canvas ?? {}, { opacity: 0, duration: 0.25, ease: "power1.inOut" }, 2.45)
    // Marca: el símbolo se traza como pistas y sus nodos se encienden
    .fromTo(dom.brand, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.3, ease: "power3.out" }, 2.38)
    .fromTo(dom.markPaths, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.3, stagger: 0.03, ease: "power2.inOut" }, 2.4)
    .fromTo(dom.markNodes, { scale: 0, transformOrigin: "50% 50%" }, { scale: 1, duration: 0.2, stagger: 0.02, ease: "back.out(2.4)" }, 2.6)
    // Nombre: cada letra sube y se enfoca, de izquierda a derecha (termina en 2.94 s)
    .fromTo(
      dom.letters,
      { opacity: 0, yPercent: 65, filter: "blur(10px)" },
      { opacity: 1, yPercent: 0, filter: "blur(0px)", duration: 0.28, stagger: 0.02, ease: "power3.out" },
      2.48,
    );

  // La línea de tiempo dura exactamente INTRO_SECONDS aunque la última animación termine antes.
  tl.set({}, {}, INTRO_SECONDS);
  return tl;
}
