/*
  Marca de Xirkuitree: un árbol de pistas de circuito con un LED al final de cada rama; sólo el
  LED naranja está encendido —circuito + tree—. La usan la intro y el encabezado del sitio.
  Todos los trazos usan pathLength="1" para que la intro los dibuje con stroke-dashoffset de 1 a 0.
*/

import { useId } from "react";

export const BRAND_NAME = "Xirkuitree";
/** Parte del nombre que va en color de acento. */
const ACCENT_FROM = 6; // "Xirkui" + "tree"

// Las pistas y los LEDs apagados toman el color del texto: claro en la intro y en el tema oscuro, oscuro en el claro.
const INK = "currentColor";
const ACCENT = "#FF7A3D";
const LED_LEGS = "M-7 0V-17M7 0V-17";
const LED_FLANGE = "M-20 -17H20V-24H-20Z";
const LED_BODY = "M-15 -24V-42A15 15 0 0 1 15 -42V-24Z";

/**
 * LED de 5 mm visto de perfil: patas, pestaña de la base y cuerpo con domo, apuntando hacia
 * arriba con las patas en (0, 0). `x`, `y` y `angle` lo colocan al final de una pista.
 * Apagado se dibuja en contorno; encendido, relleno y con resplandor.
 */
function Led({ x, y, angle, lit, fx }: { x: number; y: number; angle: number; lit?: boolean; fx: string }) {
  const color = lit ? ACCENT : INK;
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(1.3)`}>
      <g data-node>
        <path d={LED_LEGS} stroke={INK} strokeWidth="6" strokeLinecap="round" />
        {lit ? (
          <g data-glow>
            {/* halo amplio y suave */}
            <circle cx="0" cy="-38" r="34" fill={ACCENT} opacity="0.45" filter={`url(#${fx}-halo)`} />
            {/* resplandor cercano */}
            <path
              d={LED_BODY}
              fill={ACCENT}
              filter={`url(#${fx}-glow)`}
              transform="translate(0 -36) scale(1.7) translate(0 36)"
            />
          </g>
        ) : null}
        <g
          fill={lit ? color : "none"}
          stroke={color}
          strokeWidth={lit ? 0 : 6}
          strokeLinejoin="round"
        >
          <path d={LED_FLANGE} />
          <path d={LED_BODY} />
        </g>
        {/* núcleo de luz dentro del domo: el punto más brillante del LED */}
        {lit ? <ellipse data-glow cx="0" cy="-40" rx="8" ry="10" fill="#FFF1E6" filter={`url(#${fx}-core)`} /> : null}
      </g>
    </g>
  );
}

/**
 * Isotipo de Xirkuitree: árbol de pistas. Dos pistas bajan desde los LEDs superiores, se cruzan y
 * forman el tronco hueco; de él sale la rama del LED naranja, el único encendido (el nodo activo).
 * Las pistas y los LEDs apagados van en el color del texto; el LED activo, en naranja.
 */
export function BrandMark({ className }: { className?: string }) {
  // Ids únicos para los filtros: en Inicio la intro y el encabezado muestran el isotipo a la vez.
  const fx = `led${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className={className} viewBox="8 20 374 340" fill="none" aria-hidden="true">
      <defs>
        <filter id={`${fx}-glow`} x="-150%" y="-150%" width="400%" height="400%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
        <filter id={`${fx}-halo`} x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <filter id={`${fx}-core`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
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
      <Led x={170.6} y={91.4} angle={45} fx={fx} />
      <Led x={305.6} y={122.4} angle={45} fx={fx} />
      <Led x={87.5} y={178} angle={-90} fx={fx} />
      <Led x={277.5} y={240} angle={90} lit fx={fx} />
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
