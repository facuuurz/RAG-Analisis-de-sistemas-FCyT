import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/grenze/500.css";
import "@fontsource/grenze/600.css";
import "./globals.css";

const titulo = "Delta: preguntale al plan de estudios";
const descripcion =
  "Asistente para estudiantes de la Licenciatura en Sistemas de Información de la FCyT. Responde con las resoluciones y muestra el mapa de correlatividades.";

const base = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const metadata: Metadata = {
  metadataBase: base ? new URL(`https://${base}`) : undefined,
  title: titulo,
  description: descripcion,
  openGraph: { title: titulo, description: descripcion, locale: "es_AR", type: "website" },
};

export const viewport: Viewport = { themeColor: "#031c19", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
