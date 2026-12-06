"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "./theme-toggle";
import { BrandMark, type BrandSeccion } from "@/components/intro3d/brand";
import { logout } from "@/app/iniciar-sesion/actions";

const LINKS = [
  { href: "/", label: "Inicio" },
  { href: "/simulador", label: "Simulador" },
  { href: "/cursos", label: "Cursos" },
  { href: "/componentes", label: "Componentes" },
];

/** Sección del sitio en la que está el usuario: decide qué LED del logo se enciende. Fuera de las
    cuatro secciones (p. ej. Iniciar sesión) queda encendido el de Inicio. */
function seccionDe(pathname: string): BrandSeccion {
  if (pathname.startsWith("/simulador")) return "simulador";
  if (pathname.startsWith("/cursos")) return "cursos";
  if (pathname.startsWith("/componentes")) return "componentes";
  return "inicio";
}

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="site-brand" href="/" aria-label="Xirkuitree, inicio">
          {/* Isotipo: árbol de pistas con LEDs (el mismo de la intro), sin cuadro; se enciende el LED de la sección actual */}
          <span className="site-brand-mark" aria-hidden="true">
            <BrandMark className="site-brand-symbol" activo={seccionDe(pathname)} />
          </span>
          <span className="site-brand-name" aria-hidden="true">
            Xirkui<span className="site-brand-accent">tree</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="Secciones del sitio">
          {LINKS.map(({ href, label }) => {
            const active = href === "/componentes" ? pathname.startsWith(href) : href === "/cursos" ? pathname.startsWith(href) : pathname === href;
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}>
                {label}
              </Link>
            );
          })}
        </nav>
        {signedIn ? (
          <form className="site-auth-form" action={logout}>
            <button className="site-login" type="submit">Cerrar sesión</button>
          </form>
        ) : (
          <Link
            className="site-login"
            href="/iniciar-sesion"
            aria-current={pathname === "/iniciar-sesion" ? "page" : undefined}
          >
            Iniciar sesión
          </Link>
        )}
        <ThemeToggle />
      </div>
    </header>
  );
}
