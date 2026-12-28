import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fuentes propias: se precargan y no mueven el texto cuando llegan.
const archivo = localFont({
  src: "../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
  variable: "--archivo",
  fallback: ["system-ui", "sans-serif"],
});
const grenze = localFont({
  src: "../node_modules/@fontsource/grenze/files/grenze-latin-600-normal.woff2",
  weight: "600",
  variable: "--grenze",
  adjustFontFallback: "Times New Roman",
  fallback: ["Georgia", "serif"],
});

const titulo = "Licenciatura en Sistemas de Información FCyT";
const descripcion =
  "Preguntale al plan de estudios: respuestas con la resolución y la página, y un mapa de correlatividades. Proyecto estudiantil.";

const base = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const metadata: Metadata = {
  metadataBase: base ? new URL(`https://${base}`) : undefined,
  title: titulo,
  description: descripcion,
  openGraph: { title: titulo, description: descripcion, locale: "es_AR", type: "website" },
};

export const viewport: Viewport = { themeColor: "#001a2f", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={`${archivo.variable} ${grenze.variable}`}>
      <head>
        <link rel="preload" as="image" href="/mapa/portada.webp" media="(min-width: 760px)" fetchPriority="high" />
        <link rel="preload" as="image" href="/mapa/portada-movil.webp" media="(max-width: 759px)" fetchPriority="high" />
      </head>
      <body>{children}</body>
    </html>
  );
}
