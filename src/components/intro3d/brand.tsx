/*
  Marca de Xirkuitree: un árbol de pistas de circuito con un LED transparente al final de cada rama;
  sólo un LED está encendido en naranja —circuito + tree—: en el encabezado, el de la sección en la que
  está el usuario; en la intro, el de Inicio. La usan la intro y el encabezado del sitio.
  Todos los trazos usan pathLength="1" para que la intro los dibuje con stroke-dashoffset de 1 a 0.
*/

import { useId } from "react";

export const BRAND_NAME = "Xirkuitree";
/** Parte del nombre que va en color de acento. */
const ACCENT_FROM = 6; // "Xirkui" + "tree"

// Pistas y LEDs apagados toman el color del texto (currentColor): claros sobre fondo oscuro y azul marino
// en el header en modo claro. La intro siempre es oscura (.x3d-name fija #EAF2F1).
const INK = "currentColor";
const ACCENT = "#FF7A3D";
const LED_SCALE = 1.65;
const LED_LEGS = "M-7 0V-17M7 0V-17";
const LED_FLANGE = "M-20 -17H20V-24H-20Z";
const LED_BODY = "M-15 -24V-42A15 15 0 0 1 15 -42V-24Z";

/**
 * Interior de un LED transparente, visto a través del epoxi: la pata del cátodo termina en el yunque
 * (donde va el chip), la del ánodo en el poste, y un hilo une el poste con el chip.
 */
function LedInside({ color, opacity }: { color: string; opacity: number }) {
  return (
    <g fill={color} stroke={color} opacity={opacity}>
      <path d="M-7 -17V-30M7 -17V-33" fill="none" strokeWidth="3" strokeLinecap="round" />
      <path d="M-14 -30H-1V-35L-8 -38L-14 -35Z" stroke="none" />
      <path d="M4 -33H10V-36H4Z" stroke="none" />
      <path d="M7 -36Q2 -46 -6 -38" fill="none" strokeWidth="1.3" />
    </g>
  );
}

/** Reflejos especulares del domo: una franja larga en el borde y un punto de luz arriba. */
function LedShine() {
  return (
    <>
      <path d="M-10 -27V-43A11 11 0 0 1 -5 -52" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="7" cy="-50" r="2" fill="#FFFFFF" opacity="0.85" />
    </>
  );
}

/**
 * LED de 5 mm de epoxi transparente («water clear») visto de perfil, apuntando hacia arriba con las
 * patas en (0, 0); `x`, `y` y `angle` lo colocan al final de una pista. El cuerpo casi no tiene
 * relleno: como en el vidrio, los bordes reflejan más que el centro y se ve la estructura interna.
 * Encendido, la luz nace en el chip y se difunde naranja por el domo, con el interior a contraluz.
 * Las dos capas (apagado y encendido) están siempre dibujadas y se cruzan con un fundido, para que al
 * cambiar de sección un LED se apague mientras el otro se enciende. Sólo el LED encendido lleva
 * data-glow: es el que la intro hace parpadear.
 */
function Led({ x, y, angle, lit, fx }: { x: number; y: number; angle: number; lit: boolean; fx: string }) {
  const fade = { transition: "opacity 0.45s ease" };
  const glow = lit ? { "data-glow": "" } : {};
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${LED_SCALE})`}>
      <g data-node>
        <path d={LED_LEGS} stroke={INK} strokeWidth="6" strokeLinecap="round" />
        {/* apagado */}
        <g opacity={lit ? 0 : 1} style={fade}>
          <LedInside color={INK} opacity={0.8} />
          <path d={LED_FLANGE} fill={INK} fillOpacity="0.12" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
          <path d={LED_BODY} fill={`url(#${fx}-clear)`} stroke={INK} strokeOpacity="0.9" strokeWidth="3.5" strokeLinejoin="round" />
        </g>
        {/* encendido */}
        <g opacity={lit ? 1 : 0} style={fade}>
          <g {...glow}>
            {/* halo amplio y suave (degradado: no depende de la región de un filtro) */}
            <circle cx="0" cy="-38" r="80" fill={`url(#${fx}-halo)`} />
            {/* resplandor cercano */}
            <path
              d={LED_BODY}
              fill={ACCENT}
              filter={`url(#${fx}-glow)`}
              transform="translate(0 -36) scale(1.7) translate(0 36)"
            />
          </g>
          <path d={LED_FLANGE} fill={ACCENT} fillOpacity="0.65" stroke="#FFC7A3" strokeWidth="3" strokeLinejoin="round" />
          <path d={LED_BODY} fill={`url(#${fx}-lit)`} stroke="#FFC7A3" strokeWidth="3" strokeLinejoin="round" />
          <LedInside color="#9A3510" opacity={0.5} />
          {/* chip encendido sobre el yunque: el punto más brillante del LED */}
          <ellipse {...glow} cx="-6" cy="-38" rx="7" ry="6" fill="#FFFFFF" filter={`url(#${fx}-core)`} />
        </g>
        <LedShine />
      </g>
    </g>
  );
}

/**
 * Los cuatro LEDs, uno por sección del sitio. Inicio enciende el de abajo a la derecha (el nodo activo
 * original del logo, el que se enciende en la intro); Simulador, Cursos y Componentes siguen el menú en
 * el sentido de las agujas del reloj desde la izquierda. El orden del arreglo es el orden en que la intro
 * hace aparecer los LEDs: no cambiarlo.
 */
const LEDS = [
  { seccion: "cursos", x: 170.6, y: 91.4, angle: 45 }, // arriba
  { seccion: "componentes", x: 305.6, y: 122.4, angle: 45 }, // arriba a la derecha
  { seccion: "simulador", x: 87.5, y: 178, angle: -90 }, // izquierda
  { seccion: "inicio", x: 277.5, y: 240, angle: 90 }, // abajo a la derecha
] as const;

export type BrandSeccion = (typeof LEDS)[number]["seccion"];

/**
 * Isotipo de Xirkuitree: árbol de pistas. Dos pistas bajan desde los LEDs superiores, se cruzan y
 * forman el tronco hueco; de él sale la rama del LED de abajo a la derecha. Un solo LED está encendido
 * (el nodo activo): el de la sección `activo` (por defecto, Inicio).
 * Pistas y LEDs transparentes en el color del texto (currentColor); el LED activo, siempre en naranja.
 */
export function BrandMark({ className, activo = "inicio" }: { className?: string; activo?: BrandSeccion }) {
  // Ids únicos para filtros y degradados: en Inicio la intro y el encabezado muestran el isotipo a la vez.
  const fx = `led${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    // El área incluye margen para los LEDs (más grandes que las pistas); overflow visible deja salir el halo.
    <svg className={className} viewBox="-12 14 398 352" fill="none" overflow="visible" aria-hidden="true">
      <defs>
        <filter id={`${fx}-glow`} x="-150%" y="-150%" width="400%" height="400%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
        <filter id={`${fx}-core`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
        <radialGradient id={`${fx}-halo`}>
          <stop offset="0" stopColor={ACCENT} stopOpacity="0.55" />
          <stop offset="0.45" stopColor={ACCENT} stopOpacity="0.22" />
          <stop offset="1" stopColor={ACCENT} stopOpacity="0" />
        </radialGradient>
        {/* epoxi transparente: bordes más brillantes que el centro (efecto Fresnel). En el color del trazo;
            --brand-glass (0–1) atenúa el vidrio sobre fondos claros, donde un tinte oscuro pesa más. */}
        <linearGradient id={`${fx}-clear`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={INK} style={{ stopOpacity: "calc(0.45 * var(--brand-glass, 1))" }} />
          <stop offset="0.2" stopColor={INK} style={{ stopOpacity: "calc(0.07 * var(--brand-glass, 1))" }} />
          <stop offset="0.75" stopColor={INK} style={{ stopOpacity: "calc(0.04 * var(--brand-glass, 1))" }} />
          <stop offset="1" stopColor={INK} style={{ stopOpacity: "calc(0.32 * var(--brand-glass, 1))" }} />
        </linearGradient>
        {/* encendido: la luz nace en el chip (abajo) y se difunde por el domo */}
        <radialGradient id={`${fx}-lit`} cx="0.5" cy="0.62" r="0.62">
          <stop offset="0" stopColor="#FFF6EE" />
          <stop offset="0.22" stopColor="#FFC7A3" stopOpacity="0.95" />
          <stop offset="0.6" stopColor={ACCENT} stopOpacity="0.72" />
          <stop offset="1" stopColor="#FF6526" stopOpacity="0.6" />
        </radialGradient>
      </defs>
      {/* Extremos planos: las pistas terminan justo donde empiezan las patas de cada LED */}
      <g stroke={INK} strokeWidth="23" strokeLinecap="butt" strokeLinejoin="round">
        {/* rama izquierda: LED izquierdo → tronco */}
        <path data-draw d="M87.5 178H137" pathLength={1} />
        {/* LED superior → baja, cruza y llega a la rama del LED activo */}
        <path data-draw d="M170.6 91.4L137 125V180L221 264" pathLength={1} />
        {/* LED derecho → cruza, tronco hueco y sube al LED activo */}
        <path
          data-draw
          d="M305.6 122.4L275 153H240L145 248V340H200V285L245 240H277.5"
          pathLength={1}
        />
      </g>
      {/* LEDs al final de cada rama, en la dirección de su pista */}
      {LEDS.map((led) => (
        <Led key={led.seccion} x={led.x} y={led.y} angle={led.angle} lit={led.seccion === activo} fx={fx} />
      ))}
    </svg>
  );
}

/** Nombre letra por letra; con `mark`, el isotipo va delante como en el logotipo horizontal. */
export function BrandName({ className, mark }: { className?: string; mark?: boolean }) {
  return (
    <h1 className={className} aria-label={BRAND_NAME}>
      {mark ? <BrandMark className="x3d-mark" /> : null}
      {[...BRAND_NAME].map((letter, i) => (
        <span key={i} data-letter className={i >= ACCENT_FROM ? "is-accent" : undefined} aria-hidden="true">
          {letter}
        </span>
      ))}
    </h1>
  );
}
