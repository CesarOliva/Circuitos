/*
  Símbolo de Xirkuitree: un chip (contorno con pines) cruzado por dos pistas que forman la X y se
  ramifican hacia abajo como raíces/ramas de un árbol —circuito + tree—. Los nodos son pads.
  Todos los trazos usan pathLength="1" para dibujarlos con stroke-dashoffset de 1 a 0.
*/

export const BRAND_NAME = "Xirkuitree";
/** Parte del nombre que va en color de acento. */
const ACCENT_FROM = 6; // "Xirkui" + "tree"

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="x3d-mark-grad" x1="10" y1="8" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#9fd0ff" />
          <stop offset="0.55" stopColor="#1f8fff" />
          <stop offset="1" stopColor="#1259d6" />
        </linearGradient>
      </defs>
      <g stroke="url(#x3d-mark-grad)" strokeLinecap="round" strokeLinejoin="round">
        {/* cuerpo del chip */}
        <rect data-draw x="13" y="13" width="38" height="38" rx="8" strokeWidth="2.2" pathLength={1} />
        {/* pines */}
        <path data-draw d="M24 13V7M32 13V7M40 13V7M24 51v6M32 51v6M40 51v6M13 24H7M13 32H7M13 40H7M51 24h6M51 32h6M51 40h6" strokeWidth="2.2" pathLength={1} />
        {/* la X como dos pistas a 45° */}
        <path data-draw d="M21 21L32 32L43 21" strokeWidth="3" pathLength={1} />
        {/* rama inferior: se abre en dos como un árbol */}
        <path data-draw d="M32 32V37L25 44M32 37L39 44" strokeWidth="3" pathLength={1} />
      </g>
      <g fill="#cfeaff">
        <circle data-node cx="21" cy="21" r="2.6" />
        <circle data-node cx="43" cy="21" r="2.6" />
        <circle data-node cx="25" cy="44" r="2.6" />
        <circle data-node cx="39" cy="44" r="2.6" />
        <circle data-node cx="32" cy="32" r="3.4" fill="#ffffff" />
      </g>
    </svg>
  );
}

export function BrandName({ className }: { className?: string }) {
  return (
    <h1 className={className} aria-label={BRAND_NAME}>
      {[...BRAND_NAME].map((letter, i) => (
        <span key={i} data-letter className={i >= ACCENT_FROM ? "is-accent" : undefined} aria-hidden="true">
          {letter}
        </span>
      ))}
    </h1>
  );
}
