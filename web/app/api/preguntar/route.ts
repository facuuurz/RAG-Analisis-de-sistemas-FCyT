import { buscar, type Fuente } from "@/lib/buscar";
import { armarPrompt, NO_SE, NOTICIA_PLAN, preguntaPorPlanNuevo, responderConElPlan, RESPUESTA_PLAN, saludo } from "@/lib/consulta";
import { MATERIAS, materiasEn, type Avance } from "@/lib/plan";

export const runtime = "nodejs";
export const maxDuration = 60;

// Se prueban en orden: si uno no arranca a tiempo o falla, sigue el próximo.
const MODELOS = [
  ...(process.env.GEMINI_MODEL ? [{ id: process.env.GEMINI_MODEL, piensa: undefined, espera: 12_000 }] : []),
  { id: "gemini-3.5-flash-lite", piensa: "low", espera: 10_000 },
  { id: "gemini-3.6-flash", piensa: "low", espera: 10_000 },
  { id: "gemini-flash-latest", piensa: "low", espera: 12_000 },
];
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
    .filter((t: Turno) => typeof t?.pregunta === "string" && typeof t?.respuesta === "string" && !t.respuesta.includes(NO_SE))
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

  const avance: Avance = {};
  for (const { codigo } of MATERIAS) {
    const e = cuerpo.avance?.[codigo];
    if (e === "regular" || e === "aprobada") avance[codigo] = e;
  }

  const clave = process.env.GOOGLE_API_KEY;
  const charla = saludo(pregunta);
  const porPlan = preguntaPorPlanNuevo(consulta);
  const halladas = charla ? [] : buscar(consulta, porPlan ? 7 : 8);
  const fuentes: Fuente[] = porPlan ? [{ ...NOTICIA_PLAN, n: 1 }, ...halladas.map((f) => ({ ...f, n: f.n + 1 }))] : halladas;
  const enc = new TextEncoder();

  const salida = new ReadableStream({
    async start(control) {
      const enviar = (o: unknown) => control.enqueue(enc.encode(JSON.stringify(o) + "\n"));

      const sinModelo = (motivo: "sin-clave" | "error") => {
        const delPlan = porPlan ? RESPUESTA_PLAN : responderConElPlan(consulta, avance);
        // Lo calculado con el plan se respalda con el plan, no con un artículo parecido del reglamento.
        let mostrar = fuentes;
        if (delPlan && !porPlan && !materiasEn(consulta).length) {
          const tema = /cursar|rendir/i.test(consulta) ? "régimen de correlatividades para cursar tener regularizada para rendir tener aprobada" : `carga horaria total de la carrera ${consulta}`;
          mostrar = buscar(tema, 12).filter((f) => f.doc.startsWith("plan-2010")).slice(0, 2).map((f, i) => ({ ...f, n: i + 1 }));
        }
        enviar({ t: "modo", v: "documentos", motivo });
        if (delPlan) enviar({ t: "texto", v: delPlan });
        else if (!mostrar.length) enviar({ t: "texto", v: "No encontré nada sobre eso en las resoluciones. Probá con otras palabras o nombrá la materia. Si es un trámite, te pueden ayudar en Alumnado: fcyt_alumnado@uader.edu.ar." });
        enviar({ t: "fuentes", v: mostrar.slice(0, porPlan ? 1 : 3), abiertas: !delPlan });
      };

      let escrito = false;
      try {
        if (charla) {
          enviar({ t: "modo", v: "charla" });
          enviar({ t: "texto", v: charla.texto });
          return;
        }
        if (!clave) return sinModelo("sin-clave");

        const { sistema, usuario } = armarPrompt(consulta, fuentes, avance);
        const contents = [
          ...historial.flatMap((t) => [
            { role: "user", parts: [{ text: t.pregunta }] },
            { role: "model", parts: [{ text: t.respuesta }] },
          ]),
          { role: "user", parts: [{ text: usuario }] },
        ];

        let seRindio = false;
        for (const m of MODELOS) {
          // El reloj corre hasta la primera palabra; una vez que escribe, se lo deja terminar.
          const corte = new AbortController();
          const reloj = setTimeout(() => corte.abort(new Error("no arrancó a tiempo")), m.espera);
          try {
            const r = await fetch(`${BASE}/models/${m.id}:streamGenerateContent?alt=sse`, {
              method: "POST",
              headers: { "content-type": "application/json", "x-goog-api-key": clave },
              signal: AbortSignal.any([req.signal, corte.signal]),
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: sistema }] },
                contents,
                generationConfig: { temperature: 0, ...(m.piensa ? { thinkingConfig: { thinkingLevel: m.piensa } } : {}) },
              }),
            });
            if (!r.ok || !r.body) throw new Error(`respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);

            const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
            let resto = "";
            let guardado = ""; // se retiene mientras pueda ser un "no sé"
            for (;;) {
              const { value, done } = await lector.read();
              resto += value ?? "";
              const renglones = resto.split(/\r?\n/);
              resto = done ? "" : renglones.pop()!;
              for (const l of renglones) {
                if (!l.startsWith("data:")) continue;
                const partes = JSON.parse(l.slice(5))?.candidates?.[0]?.content?.parts ?? [];
                const v = partes.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? "").join("");
                if (!v) continue;
                clearTimeout(reloj);
                if (escrito) {
                  enviar({ t: "texto", v });
                  continue;
                }
                guardado += v;
                if (NO_SE.startsWith(guardado.trim().slice(0, NO_SE.length))) continue;
                escrito = true;
                enviar({ t: "modo", v: "modelo" });
                enviar({ t: "texto", v: guardado });
              }
              if (done) break;
            }
            if (!escrito) {
              if (guardado.trim() && seRindio) break; // dos modelos coinciden: no está
              seRindio ||= Boolean(guardado.trim());
              throw new Error(guardado.trim() ? "dijo que no sabe" : "no devolvió texto");
            }
            return enviar({ t: "fuentes", v: fuentes, abiertas: false });
          } catch (e) {
            if (req.signal.aborted) return;
            console.error(`Gemini ${m.id}:`, e instanceof Error ? e.message : e);
            // Si ya había escrito algo, se deja lo escrito con sus fuentes.
            if (escrito) return enviar({ t: "fuentes", v: fuentes, abiertas: false });
          } finally {
            clearTimeout(reloj);
          }
        }
        if (seRindio) {
          enviar({ t: "modo", v: "modelo" });
          enviar({ t: "texto", v: NO_SE });
          return;
        }
        sinModelo("error");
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
