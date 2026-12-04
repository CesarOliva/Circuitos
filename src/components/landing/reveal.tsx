"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Marca el bloque como visible cuando entra al viewport; el CSS hace la transición.
// Con otra className el bloque no se desvanece: solo recibe is-visible para que el CSS anime a sus hijos.
export function Reveal({ children, className = "reveal" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          element.classList.add("is-visible");
          observer.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
