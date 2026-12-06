import type { ReactNode } from "react";

/*
  Bloque «Resultado esperado» de una prueba: una caja propia con encabezado y los valores medibles
  resaltados, para compararlos de un vistazo con las lecturas del simulador.

  Se resaltan:
    · magnitudes con unidad: «19.1 mA», «≈ 0.17 W», «3–6 V», «1 kΩ», «3000 rpm»
    · banderas del simulador: «ratedPowerExceeded = no», «active = sí»
*/

// El número no puede venir pegado a letras o dígitos (así «2N2222A» no se lee como 2222 A).
const VALOR =
  /([A-Za-z]+\s*=\s*(?:sí|no)(?![\wáéíóú])|(?<![\w.])(?:[≈~]\s?)?-?\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?(?:kΩ|MΩ|Ω|mA|µA|A|mV|V|mW|W|rpm|ms|µs|s|%|kHz|Hz|µF|nF|pF|F|mH|H|lx)(?![A-Za-z]))/g;

/** «…Exceeded = sí» avisa de un límite superado: se pinta como alerta, no como valor correcto. */
const EXCEDIDO = /Exceeded\s*=\s*sí/;

function resaltar(texto: string): ReactNode[] {
  return texto.split(VALOR).map((parte, i) =>
    i % 2 === 1 ? (
      <strong key={i} className={EXCEDIDO.test(parte) ? "ficha-valor ficha-valor-alerta" : "ficha-valor"}>
        {parte}
      </strong>
    ) : (
      parte
    ),
  );
}

export function ResultadoEsperado({ children }: { children: string }) {
  return (
    <div className="ficha-resultado">
      <p className="ficha-resultado-titulo">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4.8 8.2l2.1 2.1 4.3-4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Resultado esperado
      </p>
      <p className="ficha-resultado-texto">{resaltar(children)}</p>
    </div>
  );
}
