import type { Metadata } from "next";
import PresentacionClient from "./presentacion-client";
import "@/components/intro3d/intro-3d.css";

export const metadata: Metadata = {
  title: "Presentación",
  description: "Intro animada en 3D de Xirkuitree: un circuito que se enciende y converge en la marca.",
};

export default function PresentacionPage() {
  return (
    <>
      {/* Pinta el fondo oscuro desde el HTML del servidor, antes de que cargue la escena */}
      <div className="x3d-boot" aria-hidden="true" />
      <PresentacionClient />
    </>
  );
}
