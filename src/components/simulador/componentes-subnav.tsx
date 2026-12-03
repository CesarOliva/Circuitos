"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Segundo nivel de navegación de /componentes: las dos vistas de la galería.
// Va de lo general a lo particular: la vista 2D (isométrica, ligera, la de entrada)
// y luego la 3D (interactiva, más pesada). Los filtros de cada vista (p. ej. «En placa /
// Sueltos») se quedan dentro de la página, porque no cambian de sección.
const VISTAS = [
  { href: "/componentes", label: "Componentes 2D", detalle: "Isométrico" },
  { href: "/componentes/3d", label: "Componentes 3D", detalle: "Interactivo" },
] as const;

export function ComponentesSubnav() {
  const pathname = usePathname();
  return (
    <div className="componentes-subnav">
      <nav className="componentes-subnav-inner" aria-label="Vistas de componentes">
        {VISTAS.map(({ href, label, detalle }) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
            {label}
            <span className="componentes-subnav-detalle">{detalle}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
