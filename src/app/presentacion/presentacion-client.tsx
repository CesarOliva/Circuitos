"use client";

import { useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

// La intro usa WebGL y lee la ventana al iniciar: sólo en el cliente, en su propio bundle.
const Intro3D = dynamic(() => import("@/components/intro3d/intro-3d"), { ssr: false });

const NEXT_ROUTE = "/";

export default function PresentacionClient() {
  const router = useRouter();

  // Precarga la página principal mientras corre la intro: al terminar, el cambio es inmediato.
  useEffect(() => {
    router.prefetch(NEXT_ROUTE);
  }, [router]);

  const goHome = useCallback(() => router.replace(NEXT_ROUTE), [router]);

  return <Intro3D onDone={goHome} />;
}
