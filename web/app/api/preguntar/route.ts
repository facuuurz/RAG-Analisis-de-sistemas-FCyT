import { buscar } from "@/lib/buscar";
import { armarPrompt, responderConElPlan } from "@/lib/consulta";
import { materiasEn } from "@/lib/plan";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODELO = process.env.GEMINI_MODEL || "gemini-flash-latest";
const BASE = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
const LARGO_MAXIMO = 500;

// Freno por visitante para cuidar la cuota gratuita. Vive en memoria de cada instancia.
const POR_MINUTO = 10;
const visitas = new Map<string, number[]>();
function pasoElLimite(ip: string) {
  const ahora = Date.now();
  const ultimas = (visitas.get(ip) ?? []).filter((t) => ahora - t < 60_000);
  ultimas.push(ahora);
  visitas.set(ip, ultimas);
  if (visitas.size > 5000) visitas.clear();
  return ultimas.length > POR_MINUTO;
}

type Turno = { pregunta: string; respuesta: string };

export async function POST(req: Request) {
  const cuerpo = await req.json().catch(() => null);
  const pregunta = typeof cuerpo?.pregunta === "string" ? cuerpo.pregunta.trim() : "";
  if (!pregunta) return Response.json({ error: "Escribí una pregunta." }, { status: 400 });
  if (pregunta.length > LARGO_MAXIMO)
    return Response.json({ error: `La pregunta puede tener hasta ${LARGO_MAXIMO} caracteres.` }, { status: 400 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (pasoElLimite(ip))
    return Response.json({ error: "Hiciste muchas preguntas seguidas. Esperá un minuto y volvé a probar." }, { status: 429 });

  const historial: Turno[] = (Array.isArray(cuerpo.historial) ? cuerpo.historial : [])
    .filter((t: Turno) => typeof t?.pregunta === "string" && typeof t?.respuesta === "string")
    .slice(-3)
    .map((t: Turno) => ({ pregunta: t.pregunta.slice(0, LARGO_MAXIMO), respuesta: t.respuesta.slice(0, 1500) }));

  // "¿Y para rendirla?" se entiende junto con la pregunta anterior.
  const anterior = historial.at(-1)?.pregunta;
  const seguida =
    anterior &&
    !materiasEn(pregunta).length &&
    pregunta.split(/\s+/).length <= 9 &&
    /^[¿\s]*(y|pero|entonces|eso|esa|ese)\s|\b(esa|esta|dicha) materia\b|[aei]r(la|lo|las|los)\b/i.test(pregunta);
  const consulta = seguida ? `${anterior} ${pregunta}` : pregunta;

  const clave = process.env.GOOGLE_API_KEY;
  const fuentes = buscar(consulta, 8);
  const enc = new TextEncoder();

  const salida = new ReadableStream({
    async start(control) {
      const enviar = (o: unknown) => control.enqueue(enc.encode(JSON.stringify(o) + "\n"));

      const sinModelo = (motivo: "sin-clave" | "error") => {
        const delPlan = responderConElPlan(consulta);
        enviar({ t: "modo", v: "documentos", motivo });
        if (delPlan) enviar({ t: "texto", v: delPlan });
        else if (!fuentes.length) enviar({ t: "texto", v: "No encontré nada sobre eso en las resoluciones." });
        enviar({ t: "fuentes", v: fuentes.slice(0, 3), abiertas: !delPlan });
      };

      try {
        if (!clave) return sinModelo("sin-clave");

        const { sistema, usuario } = armarPrompt(consulta, fuentes);
        const r = await fetch(`${BASE}/models/${MODELO}:streamGenerateContent?alt=sse`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": clave },
          signal: req.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sistema }] },
            contents: [
              ...historial.flatMap((t) => [
                { role: "user", parts: [{ text: t.pregunta }] },
                { role: "model", parts: [{ text: t.respuesta }] },
              ]),
              { role: "user", parts: [{ text: usuario }] },
            ],
            generationConfig: { temperature: 0 },
          }),
        });
        if (!r.ok || !r.body) {
          console.error("Gemini respondió", r.status, (await r.text()).slice(0, 400));
          return sinModelo("error");
        }

        enviar({ t: "modo", v: "modelo" });
        const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
        let resto = "";
        let escrito = false;
        for (;;) {
          const { value, done } = await lector.read();
          resto += value ?? "";
          const renglones = resto.split(/\r?\n/);
          resto = done ? "" : renglones.pop()!;
          for (const l of renglones) {
            if (!l.startsWith("data:")) continue;
            const partes = JSON.parse(l.slice(5))?.candidates?.[0]?.content?.parts ?? [];
            const v = partes.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? "").join("");
            if (v) {
              escrito = true;
              enviar({ t: "texto", v });
            }
          }
          if (done) break;
        }
        if (escrito) enviar({ t: "fuentes", v: fuentes, abiertas: false });
        else sinModelo("error");
      } catch (e) {
        if (!req.signal.aborted) {
          console.error("Falló la consulta", e);
          sinModelo("error");
        }
      } finally {
        control.close();
      }
    },
  });

  return new Response(salida, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
