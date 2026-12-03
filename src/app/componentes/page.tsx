import type { Metadata } from "next";
import "@/components/iso/iso.css";
import "@/components/simulador/simulador.css";
import { CATALOG } from "@/components/simulador/catalog";
import { BOARD_LIST } from "@/components/simulador/boards";
import { BoardFigure } from "@/components/simulador/board-figure";
import { ComponentFigure } from "@/components/simulador/figure";

export const metadata: Metadata = {
  title: "Componentes del simulador",
  description: "Cada clase de componente del simulador de circuitos, dibujada en isométrico con sus terminales.",
};

export default function ComponentesPage() {
  return (
    <main className="iso sim-gallery">
      <header className="sim-header">
        <h1>Componentes del simulador</h1>
        <p>Pasa sobre un terminal para identificarlo. Selecciona un componente para abrir su ficha técnica.</p>
      </header>
      <section className="sim-grid">
        {CATALOG.map((entry, index) => (
          <ComponentFigure key={entry.component.id} entry={entry} index={index} linkToFicha />
        ))}
        {BOARD_LIST.map((design, index) => (
          <BoardFigure key={design.id} design={design} index={CATALOG.length + index} linkToFicha />
        ))}
      </section>
    </main>
  );
}
