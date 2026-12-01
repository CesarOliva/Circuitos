"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { introPlayed } from "./played";
import "./intro-3d.css";

// Mientras llega el código de la escena se muestra el fondo de la intro (también en el HTML del
// servidor), así la página de inicio no asoma antes de que empiece.
const Intro3D = dynamic(() => import("./intro-3d"), {
  ssr: false,
  loading: () => <div className="x3d-boot" aria-hidden="true" />,
});

/** Intro de Xirkuitree sobre la página de inicio: se reproduce y al terminar se quita. */
export function HomeIntro() {
  // En el servidor y en la primera carga vale true; al navegar de vuelta a Inicio, false.
  const [show, setShow] = useState(() => typeof window === "undefined" || !introPlayed());
  return show ? <Intro3D onDone={() => setShow(false)} /> : null;
}
