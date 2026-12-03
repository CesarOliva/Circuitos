import "@/components/simulador/componentes-subnav.css";
import { ComponentesSubnav } from "@/components/simulador/componentes-subnav";

export default function ComponentesLayout({ children }: LayoutProps<"/componentes">) {
  return (
    <>
      <ComponentesSubnav />
      {children}
    </>
  );
}
