import Link from "next/link";
import type { ReactNode } from "react";
import { fichaPorSlug } from ".";
import "./con-ficha.css";

/** Heading that opens the part's technical sheet (used on the faults page). */
export function TituloConFicha({ slug, children }: { slug: string; children: ReactNode }) {
  const ficha = fichaPorSlug(slug);
  return <h2>{ficha ? <Link className="con-ficha-titulo" href={`/componentes/${ficha.slug}`}>{children} →</Link> : children}</h2>;
}
