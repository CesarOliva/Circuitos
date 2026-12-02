/*
  Marca de Xirkuitree, propuesta C «Unión esquemática»: dos conductores se unen en un punto
  relleno turquesa (convención de esquemáticos: unión = conexión) y un tronco baja a una segunda
  unión que se abre en dos raíces —circuito + tree—. Los extremos son terminales.
  Todos los trazos usan pathLength="1" para dibujarlos con stroke-dashoffset de 1 a 0.
*/

export const BRAND_NAME = "Xirkuitree";
/** Parte del nombre que va en color de acento. */
const ACCENT_FROM = 6; // "Xirkui" + "tree"

/**
 * Isotipo de Xirkuitree: árbol de pistas. Dos pistas bajan desde los terminales superiores, se
 * cruzan y forman el tronco hueco; de él sale la rama del terminal turquesa (el nodo activo).
 * Versión para fondo oscuro: pistas claras y terminal activo en turquesa eléctrico.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="30 40 326 314" fill="none" aria-hidden="true">
      <g stroke="#EAF2F1" strokeWidth="23" strokeLinecap="round" strokeLinejoin="round">
        {/* rama izquierda: terminal izquierdo → tronco */}
        <path data-draw d="M87.5 178H137" pathLength={1} />
        {/* terminal superior → baja, cruza y llega a la rama del terminal activo */}
        <path data-draw d="M170.6 91.4L137 125V180L221 264" pathLength={1} />
        {/* terminal derecho → cruza, tronco hueco y sube al terminal activo */}
        <path
          data-draw
          d="M305.6 122.4L275 153H240L145 248V340H200V285L245 240H277.5"
          pathLength={1}
        />
      </g>
      <g stroke="#EAF2F1" strokeWidth="17">
        <circle data-node cx="190" cy="72" r="20" />
        <circle data-node cx="325" cy="103" r="20" />
        <circle data-node cx="60" cy="178" r="20" />
      </g>
      <circle data-node cx="305" cy="240" r="20" stroke="#00D2A5" strokeWidth="17" />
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
