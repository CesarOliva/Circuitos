"use client";

import { useEffect, useState } from "react";

/*
  Índice lateral de la ficha que sigue la lectura: la sección que se está viendo queda iluminada.
  La activa es la última cuyo título ya pasó la línea de lectura (a un 30 % de la altura de la
  ventana); al llegar al final de la página se ilumina la última sección.
*/

const LINEA_LECTURA = 0.3;

export function IndiceFicha({ secciones }: { secciones: readonly (readonly [string, string])[] }) {
  const [activa, setActiva] = useState<string>(secciones[0]?.[0] ?? "");

  useEffect(() => {
    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      const linea = innerHeight * LINEA_LECTURA;
      const alFinal = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      let actual = secciones[0]?.[0] ?? "";
      for (const [id] of secciones) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= linea) actual = id;
      }
      if (alFinal) actual = secciones[secciones.length - 1]?.[0] ?? actual;
      setActiva(actual);
    };
    const pedir = () => {
      if (!cuadro) cuadro = requestAnimationFrame(medir);
    };
    medir();
    addEventListener("scroll", pedir, { passive: true });
    addEventListener("resize", pedir);
    return () => {
      cancelAnimationFrame(cuadro);
      removeEventListener("scroll", pedir);
      removeEventListener("resize", pedir);
    };
  }, [secciones]);

  return (
    <nav className="ficha-indice" aria-label="Secciones de la ficha">
      {secciones.map(([id, texto]) => (
        <a key={id} href={`#${id}`} aria-current={id === activa ? "location" : undefined}>
          {texto}
        </a>
      ))}
    </nav>
  );
}
