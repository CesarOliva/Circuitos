import Link from "next/link";
import { formatProperty, type Spec } from "./catalog";
import { cueNotes, type Fault } from "./faults";
import { fichaPorSlug } from "./fichas";

// Under each card: the class name followed by every technical property from getProperties().
// A failed part also says which failure it is, what the datasheet says it does, and what the drawing marks.
// linkToFicha adds a link to the technical sheet next to the class name; omitted on the sheet's own page.
export function Caption({ spec, fault, linkToFicha }: { spec: Spec; fault?: Fault; linkToFicha?: boolean }) {
  const notas = fault ? cueNotes(fault.cues, spec.terminals.map((terminal) => terminal.id)) : [];
  const ficha = linkToFicha ? fichaPorSlug(spec.type) : undefined;
  return (
    <>
      {fault ? (
        <span className="sim-fault">
          <strong>{fault.label}.</strong> {fault.symptom}{notas.length ? ` En el dibujo: ${notas.join("; ")}.` : ""}
        </span>
      ) : null}
      <span className="sim-class-row">
        <span className="sim-class">
          <code>{spec.className}</code>
        </span>
        {ficha ? (
          <Link className="sim-ficha-link" href={`/componentes/${ficha.slug}`} aria-label={`Ver ficha técnica de ${ficha.titulo}`}>
            Ver ficha técnica →
          </Link>
        ) : null}
      </span>
      <dl className="sim-properties">
        {Object.entries(spec.properties).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{formatProperty(key, value)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const FOLDER_LABELS: Record<Spec["folder"], string> = {
  sources: "Fuentes",
  actuators: "Actuadores",
  controls: "Controles",
  passive: "Pasivos",
  semiconductors: "Semiconductores",
  sensors: "Sensores",
  boards: "Placas",
};

export const figureNumber = (index: number, spec: Spec) => FOLDER_LABELS[spec.folder];
