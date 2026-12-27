import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/grenze/500.css";
import "@fontsource/grenze/600.css";
import "./globals.css";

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

export const viewport: Viewport = { themeColor: "#001a2f", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <head>
        <link rel="preload" as="image" href="/mapa/portada.webp" fetchPriority="high" />
      </head>
      <body>{children}</body>
    </html>
  );
}
