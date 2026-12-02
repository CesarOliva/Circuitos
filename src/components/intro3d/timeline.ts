import { gsap } from "gsap";

/*
  Línea de tiempo de la intro (3000 ms exactos): el logotipo de Xirkuitree sobre el fondo oscuro.

  La línea de tiempo GSAP queda en pausa: el bucle de la intro la posiciona en cada cuadro con
  `timeline.time(transcurrido)`, a partir de performance.now(), para que la duración no se estire.

    0.0 – 0.3  fondo oscuro
    0.3 – 0.9  el isotipo se traza: terminales, pistas hacia la unión, tronco y raíces
    0.5 – 1.0  cada letra del nombre sube y se enfoca, de izquierda a derecha
    1.0 – 3.0  el logotipo se mantiene
*/

export const INTRO_SECONDS = 3;
export const INTRO_MS = INTRO_SECONDS * 1000;

export type IntroDom = {
  brand: HTMLElement;
  markPaths: Element[];
  markNodes: Element[];
  letters: HTMLElement[];
};

export function buildIntroTimeline(dom: IntroDom) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } });

  tl.fromTo(dom.brand, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.4, ease: "power3.out" }, 0.3)
    // Isotipo: aparecen los terminales y las uniones, y las pistas se dibujan entre ellos
    .fromTo(
      dom.markNodes,
      { scale: 0, transformOrigin: "50% 50%" },
      { scale: 1, duration: 0.24, stagger: 0.05, ease: "back.out(2.4)" },
      0.3,
    )
    .fromTo(dom.markPaths, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.24, stagger: 0.07, ease: "power2.inOut" }, 0.4)
    // Nombre: cada letra sube y se enfoca, de izquierda a derecha
    .fromTo(
      dom.letters,
      { opacity: 0, yPercent: 65, filter: "blur(10px)" },
      { opacity: 1, yPercent: 0, filter: "blur(0px)", duration: 0.3, stagger: 0.02, ease: "power3.out" },
      0.5,
    );

  // La línea de tiempo dura exactamente INTRO_SECONDS aunque la última animación termine antes.
  tl.set({}, {}, INTRO_SECONDS);
  return tl;
}
