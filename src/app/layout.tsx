import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import "@/components/site/site.css";
import { SiteHeader } from "@/components/site/site-header";
import { SpotlightTracker } from "@/components/site/spotlight-tracker";
import { signedInUserId } from "@/lib/account-session";
import { accountProfile } from "@/lib/account-profile";

export const metadata: Metadata = {
  title: {
    default: "Xirkuitree — Simulador de electrónica",
    template: "%s · Xirkuitree",
  },
  description:
    "Arma un circuito en la protoboard, simúlalo y examina cada componente en isométrico y 3D, con sus fallos reales.",
};

// globals.css usa estas fuentes (--font-plex-sans y --font-plex-mono): sin ellas todo el sitio cae en Times.
const plexSans = IBM_Plex_Sans({ subsets: ["latin", "latin-ext"], weight: "variable", variable: "--font-plex-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600"], variable: "--font-plex-mono" });


export default async function RootLayout({ children }: LayoutProps<"/">) {
  const userId = await signedInUserId();
  const account = userId ? await accountProfile(userId) : null;

  return (
    <html
      lang="es"
      data-theme="dark"
      suppressHydrationWarning
      className={`${plexSans.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SiteHeader avatar={account?.avatar ?? null} />
        <SpotlightTracker />
        {children}
      </body>
    </html>
  );
}
