import { gsap } from "gsap";

/*
  Línea de tiempo de la intro (2000 ms exactos): el logotipo de Xirkuitree sobre el fondo oscuro.

  La línea de tiempo GSAP queda en pausa: el bucle de la intro la posiciona en cada cuadro con
  `timeline.time(transcurrido)`, a partir de performance.now(), para que la duración no se estire.

    0.0 – 0.3  fondo oscuro
    0.3 – 0.9  el isotipo se traza: aparecen los LEDs, las pistas se dibujan y se enciende el LED turquesa
    0.5 – 1.0  cada letra del nombre sube y se enfoca, de izquierda a derecha
    0.9 – 1.3  "tree" se enciende con el LED
    1.3 – 2.0  el logotipo se mantiene
*/

export const INTRO_SECONDS = 2;
export const INTRO_MS = INTRO_SECONDS * 1000;

export type IntroDom = {
  brand: HTMLElement;
  markPaths: Element[];
  markNodes: Element[];
  /** resplandor del LED activo */
  glow: Element[];
  letters: HTMLElement[];
  /** el título: su variable --x3d-tree-glow enciende la luz de "tree" */
  name: HTMLElement | null;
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
    // La corriente llega al LED activo: se enciende con un parpadeo breve y queda prendido
    .fromTo(dom.glow, { opacity: 0 }, { opacity: 1, duration: 0.08, ease: "power2.in" }, 0.78)
    .to(dom.glow, { opacity: 0.4, duration: 0.06 }, 0.86)
    .to(dom.glow, { opacity: 1, duration: 0.25 }, 0.92)
    // Nombre: cada letra sube y se enfoca, de izquierda a derecha
    .fromTo(
      dom.letters,
      { opacity: 0, yPercent: 65, filter: "blur(10px)" },
      // clearProps: al terminar se quita el filter; si queda blur(0px), encierra el resplandor de "tree" en una capa
      { opacity: 1, yPercent: 0, filter: "blur(0px)", duration: 0.3, stagger: 0.02, ease: "power3.out", clearProps: "filter" },
      0.5,
    )
    // "tree" se enciende con el mismo parpadeo del LED, un instante después (la corriente llega)
    .fromTo(dom.name ?? {}, { "--x3d-tree-glow": 0 }, { "--x3d-tree-glow": 1, duration: 0.08, ease: "power2.in" }, 0.9)
    .to(dom.name ?? {}, { "--x3d-tree-glow": 0.4, duration: 0.06 }, 0.98)
    .to(dom.name ?? {}, { "--x3d-tree-glow": 1, duration: 0.25 }, 1.04);

  // La línea de tiempo dura exactamente INTRO_SECONDS aunque la última animación termine antes.
  tl.set({}, {}, INTRO_SECONDS);
  return tl;
}
