import { gsap } from "gsap";

/*
  Línea de tiempo de la intro (3000 ms exactos): sólo el nombre Xirkuitree sobre el fondo oscuro.

  La línea de tiempo GSAP queda en pausa: el bucle de la intro la posiciona en cada cuadro con
  `timeline.time(transcurrido)`, a partir de performance.now(), para que la duración no se estire.

    0.0 – 0.3  fondo oscuro
    0.3 – 0.8  cada letra del nombre sube y se enfoca, de izquierda a derecha
    0.8 – 3.0  el nombre se mantiene
*/

export const INTRO_SECONDS = 3;
export const INTRO_MS = INTRO_SECONDS * 1000;

export type IntroDom = {
  brand: HTMLElement;
  letters: HTMLElement[];
};

export function buildIntroTimeline(dom: IntroDom) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } });

  tl.fromTo(dom.brand, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.4, ease: "power3.out" }, 0.3)
    .fromTo(
      dom.letters,
      { opacity: 0, yPercent: 65, filter: "blur(10px)" },
      { opacity: 1, yPercent: 0, filter: "blur(0px)", duration: 0.3, stagger: 0.02, ease: "power3.out" },
      0.32,
    );

  // La línea de tiempo dura exactamente INTRO_SECONDS aunque la última animación termine antes.
  tl.set({}, {}, INTRO_SECONDS);
  return tl;
}
