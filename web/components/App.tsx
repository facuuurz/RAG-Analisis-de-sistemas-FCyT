"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mapa as Escena } from "@/lib/escena";
import { AREAS, HORAS_TOTALES, MATERIAS, habilita, materiasEn, porCodigo, puedeCursar, puedeRendir, rioAbajo, rioArriba, type Area, type Avance, type Estado, type Materia } from "@/lib/plan";
import documentos from "@/lib/generado/documentos.json";
import contenidos from "@/lib/generado/contenidos.json";
import Preguntar from "./Preguntar";
import Texto from "./Texto";

type Fuente = { n: number; doc: string; titulo: string; norma: string; pagina: number; texto: string };
type Turno = {
  id: number;
  pregunta: string;
  respuesta: string;
  fuentes: Fuente[];
  abiertas: boolean;
  modo?: "modelo" | "documentos";
  motivo?: "sin-clave" | "error";
  estado: "buscando" | "escribiendo" | "listo" | "error";
};
type PanelId = "chat" | "materia" | "avance" | "documentos";

const EJEMPLOS = [
  "¿Qué necesito para cursar Inteligencia Artificial?",
  "¿Cuánto dura la regularidad de una materia?",
  "¿Cuándo son las mesas de examen?",
  "¿Cómo pido una equivalencia?",
];
const ANIOS = ["Primer año", "Segundo año", "Tercer año", "Cuarto año", "Quinto año"];
const GUARDADO = "delta.avance";
const numero = (n: number) => n.toLocaleString("es-AR");
const CORTOS: Record<number, string> = { 212: "Ecuaciones Diferenciales y Cálculo Multiv.", 533: "Tesina de Grado" };

export default function App() {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const escena = useRef<Escena | null>(null);
  const [lista, setLista] = useState(false);
  const [sinMapa, setSinMapa] = useState(false);
  const [vista, setVista] = useState<"inicio" | "mapa">("inicio");
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [avance, setAvance] = useState<Avance>({});
  const corte = useRef<AbortController | null>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const seguir = useRef(true);

  const ocupado = turnos.at(-1)?.estado === "buscando" || turnos.at(-1)?.estado === "escribiendo";

  // ── Mapa ──
  useEffect(() => {
    let vivo = true;
    const arrancar = async () => {
      try {
        const { Mapa } = await import("@/lib/escena");
        if (!vivo || !lienzo.current) return;
        const e = await Mapa.crear(lienzo.current);
        if (!vivo) return e.destruir();
        escena.current = e;
        document.querySelectorAll<HTMLElement>("[data-codigo]").forEach((el) => e.registrar(Number(el.dataset.codigo), el));
        setLista(true);
      } catch (err) {
        console.error(err);
        if (vivo) setSinMapa(true);
      }
    };
    // Primero la página se puede leer y usar; el mapa llega después sobre su propia foto.
    const espera = "requestIdleCallback" in window ? requestIdleCallback(arrancar, { timeout: 1200 }) : setTimeout(arrancar, 200);
    return () => {
      vivo = false;
      if ("cancelIdleCallback" in window) cancelIdleCallback(espera as number);
      else clearTimeout(espera as number);
      escena.current?.destruir();
      escena.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem(GUARDADO) ?? "{}");
      const limpio: Avance = {};
      for (const m of MATERIAS) if (g[m.codigo] === "regular" || g[m.codigo] === "aprobada") limpio[m.codigo] = g[m.codigo];
      setAvance(limpio);
    } catch {}
  }, []);

  const cambiarAvance = (f: (a: Avance) => Avance) =>
    setAvance((a) => {
      const n = f(a);
      try {
        localStorage.setItem(GUARDADO, JSON.stringify(n));
      } catch {}
      return n;
    });
  const marcar = (codigo: number, e: Estado | undefined) => cambiarAvance((a) => ({ ...a, [codigo]: e }));

  const conAvance = MATERIAS.some((m) => avance[m.codigo]);
  const disponibles = useMemo(() => MATERIAS.filter((m) => puedeCursar(m, avance)), [avance]);
  const rendibles = useMemo(() => MATERIAS.filter((m) => puedeRendir(m, avance)), [avance]);

  const ultimo = turnos.at(-1);
  const foco = useMemo(() => {
    const nada = { sel: null, arriba: new Set<number>(), abajo: new Set<number>(), citadas: new Set<number>() };
    const una = (c: number) => ({ ...nada, sel: c, arriba: rioArriba(c), abajo: rioAbajo(c) });
    if (panel === "materia" && sel) return una(sel);
    if (panel === "chat" && ultimo) {
      const enPregunta = materiasEn(ultimo.pregunta);
      if (enPregunta.length === 1) return una(enPregunta[0]);
      const todas = new Set([...enPregunta, ...(ultimo.estado === "listo" ? materiasEn(ultimo.respuesta, true) : [])]);
      if (todas.size === 1) return una([...todas][0]);
      if (todas.size && todas.size <= 16) return { ...nada, citadas: todas };
    }
    return nada;
  }, [panel, sel, ultimo?.pregunta, ultimo?.estado === "listo"]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => escena.current?.setVista(vista), [vista, lista]);
  useEffect(() => escena.current?.setFoco(foco), [foco, lista]);
  useEffect(() => escena.current?.setAvance(avance, new Set(conAvance ? disponibles.map((m) => m.codigo) : [])), [avance, disponibles, conAvance, lista]);
  useEffect(() => {
    const medir = () => {
      const angosto = innerWidth < 760;
      const abierto = panel !== null;
      escena.current?.setMargen(
        abierto && !angosto ? Math.min(500, innerWidth * 0.44) : 0,
        abierto && angosto ? innerHeight * 0.6 : vista === "mapa" ? (angosto ? 150 : panel === "chat" ? 100 : abierto || innerWidth < 1180 ? 145 : 100) : 0,
        vista === "mapa" ? (angosto ? 96 : 64) : 0,
      );
    };
    medir();
    addEventListener("resize", medir);
    return () => removeEventListener("resize", medir);
  }, [panel, vista, lista]);

  // ── Moverse ──
  const abrir = useCallback((p: PanelId | null) => {
    setVista("mapa");
    setPanel(p);
  }, []);
  const verMateria = useCallback((c: number) => {
    setSel(c);
    setVista("mapa");
    setPanel("materia");
  }, []);
  const inicio = () => {
    setPanel(null);
    setVista("inicio");
  };

  useEffect(() => {
    const t = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement)?.closest?.("input, textarea");
      if (e.key === "Escape") setPanel(null);
      else if (e.key === "/" && !escribiendo && !e.ctrlKey && !e.metaKey) {
        const c = [...document.querySelectorAll<HTMLElement>("[data-atajo]")].find((x) => x.offsetParent);
        if (c) {
          e.preventDefault();
          c.focus();
        }
      }
    };
    addEventListener("keydown", t);
    return () => removeEventListener("keydown", t);
  }, []);

  useEffect(() => {
    if (!panel) return;
    if (panel !== "chat") {
      cuerpo.current?.scrollTo({ top: 0 });
      titulo.current?.focus({ preventScroll: true });
    }
  }, [panel, sel]);

  // ── Preguntar ──
  const preguntar = useCallback(
    async (pregunta: string) => {
      corte.current?.abort();
      const ac = new AbortController();
      corte.current = ac;
      const id = Date.now();
      const historial = turnos.filter((t) => t.estado === "listo" && t.respuesta).slice(-3).map(({ pregunta, respuesta }) => ({ pregunta, respuesta }));
      const tocar = (f: (t: Turno) => Partial<Turno>) => setTurnos((ts) => ts.map((t) => (t.id === id ? { ...t, ...f(t) } : t)));
      setTurnos((ts) => [
        ...ts.map((t): Turno => (t.estado === "buscando" || t.estado === "escribiendo" ? { ...t, estado: "listo" } : t)),
        { id, pregunta, respuesta: "", fuentes: [], abiertas: false, estado: "buscando" },
      ]);
      seguir.current = true;
      setVista("mapa");
      setPanel("chat");
      try {
        const r = await fetch("/api/preguntar", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pregunta, historial }),
          signal: ac.signal,
        });
        if (!r.ok || !r.body) {
          const e = await r.json().catch(() => null);
          tocar(() => ({ estado: "error", respuesta: e?.error ?? "El servidor no respondió. Probá de nuevo en un momento." }));
          return;
        }
        const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
        let resto = "";
        for (;;) {
          const { value, done } = await lector.read();
          resto += value ?? "";
          const renglones = resto.split("\n");
          resto = renglones.pop()!;
          for (const l of renglones) {
            if (!l) continue;
            const o = JSON.parse(l);
            if (o.t === "texto") tocar((t) => ({ respuesta: t.respuesta + o.v, estado: "escribiendo" }));
            else if (o.t === "fuentes") tocar(() => ({ fuentes: o.v, abiertas: o.abiertas }));
            else if (o.t === "modo") tocar(() => ({ modo: o.v, motivo: o.motivo }));
          }
          if (done) break;
        }
        tocar(() => ({ estado: "listo" }));
      } catch {
        if (!ac.signal.aborted) tocar(() => ({ estado: "error", respuesta: "Se cortó la conexión. Revisá internet y volvé a preguntar." }));
      }
    },
    [turnos],
  );

  useEffect(() => {
    if (panel !== "chat" || !seguir.current) return;
    const c = cuerpo.current;
    const t = c?.querySelector<HTMLElement>(".turno:last-of-type");
    if (c && t) c.scrollTo({ top: Math.min(t.offsetTop - 12, c.scrollHeight), behavior: "smooth" });
  }, [turnos.length, panel]);

  const materia = sel ? porCodigo.get(sel)! : null;
  const nombrePanel = panel === "materia" ? "materia" : panel;

  return (
    <div className={`app ${vista} ${panel ? "con-panel" : ""} ${sinMapa ? "plano" : ""}`}>
      <canvas ref={lienzo} className={lista ? "lienzo lista" : "lienzo"} aria-hidden="true" />

      <div className="etiquetas" role="group" inert={vista !== "mapa"} aria-label="Materias en el mapa">
        {ANIOS.map((a, i) => (
          <div key={a} className="cartel" data-codigo={i + 1} aria-hidden="true">
            <span>{a}</span>
          </div>
        ))}
        {MATERIAS.map((m) => (
          <div key={m.codigo} className={`etiqueta ${sel === m.codigo && panel === "materia" ? "elegida" : ""}`} data-codigo={m.codigo}>
            <button type="button" onClick={() => verMateria(m.codigo)} tabIndex={vista === "mapa" ? 0 : -1}>
              <span className="nombre">{CORTOS[m.codigo] ?? m.nombre}</span>
            </button>
          </div>
        ))}
      </div>

      <div className="velo" aria-hidden="true" />

      <header className="barra">
        <button type="button" className="marca" onClick={inicio} aria-label="Licenciatura en Sistemas de Información FCyT, volver al inicio">
          <span>Licenciatura en Sistemas</span> <span>de Información FCyT</span>
        </button>
        <nav aria-label="Secciones">
          <button type="button" aria-pressed={vista === "mapa" && (panel === null || panel === "materia")} onClick={() => abrir(null)}>
            Mapa
          </button>
          <button type="button" aria-pressed={panel === "avance"} onClick={() => abrir("avance")}>
            Mi avance
          </button>
          <button type="button" aria-pressed={panel === "documentos"} onClick={() => abrir("documentos")}>
            Documentos
          </button>
        </nav>
      </header>

      <main className="portada" inert={vista !== "inicio"}>
        <h1>Preguntale al plan de estudios</h1>
        <p className="bajada">
          Correlativas, regularidad, mesas de examen y equivalencias. Cada respuesta te muestra la resolución y la página de donde sale.
        </p>
        <Preguntar grande atajo onPreguntar={preguntar} ocupado={ocupado} ejemplo="Escribí tu duda" />
        <ul className="ejemplos">
          {EJEMPLOS.map((e) => (
            <li key={e}>
              <button type="button" onClick={() => preguntar(e)}>
                {e}
              </button>
            </li>
          ))}
        </ul>
        <p className="aviso">
          Corresponde al plan 2010 (Res. CS N° 397/10). Si ingresaste en 2026 o después, te toca{" "}
          <a href="https://fcyt.uader.edu.ar/la-fcyt-implementara-nuevos-planes-de-estudio-en-tres-carreras-a-partir-de-2027/">el plan nuevo</a>.
          <br />
          Proyecto estudiantil, no es un canal oficial de la UADER. Ante un trámite, confirmá en Alumnado.{" "}
          <a href="https://github.com/facuuurz/RAG-Analisis-de-sistemas-FCyT">Código en GitHub</a>
        </p>
      </main>

      {vista === "mapa" && (
        <div className="pie" inert={panel !== null && typeof innerWidth === "number" && innerWidth < 760}>
          {sinMapa && <p className="sin-mapa">Este navegador no puede dibujar el mapa en 3D. En Mi avance tenés las mismas materias en lista.</p>}
          <div className="referencias">
            <ul>
              {(Object.keys(AREAS) as Area[]).map((a) => (
                <li key={a}>
                  <i style={{ background: AREAS[a].color }} />
                  {AREAS[a].nombre}
                </li>
              ))}
            </ul>
            <div className="zoom" hidden={sinMapa}>
              <button type="button" aria-label="Acercar el mapa" onClick={() => escena.current?.acercar(0.75)}>
                +
              </button>
              <button type="button" aria-label="Alejar el mapa" onClick={() => escena.current?.acercar(1.33)}>
                −
              </button>
            </div>
          </div>
          {panel !== "chat" && (
            <Preguntar onPreguntar={preguntar} ocupado={ocupado} atajo ejemplo="Preguntá algo" />
          )}
        </div>
      )}

      <aside className="panel" inert={!panel} aria-label="Detalle">
        <svg className="orilla" viewBox="0 0 40 1000" preserveAspectRatio="none" aria-hidden="true">
          <path className="limo" d="M41 0H22C6 60 30 110 20 170S2 270 14 340s20 90 8 160-18 110-4 180 20 80 8 150-16 110 0 170h15Z" />
          <path className="playa" d="M41 0H29C14 62 36 112 27 172S10 272 21 342s20 90 9 160-17 110-4 180 19 80 8 150-15 108 0 168h7Z" />
        </svg>
        <button type="button" className="cerrar" onClick={() => setPanel(null)} aria-label="Cerrar">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="m4 4 12 12M16 4 4 16" />
          </svg>
        </button>

        <div
          className="cuerpo"
          ref={cuerpo}
          key={nombrePanel === "chat" ? "chat" : "otros"}
          onWheel={() => (seguir.current = false)}
          onTouchMove={() => (seguir.current = false)}
        >
          {panel === "chat" && (
            <div className="charla" aria-live="polite">
              {turnos.map((t) => (
                <Respuesta key={t.id} turno={t} onMateria={verMateria} onOtraVez={() => preguntar(t.pregunta)} />
              ))}
            </div>
          )}

          {panel === "materia" && materia && (
            <Ficha
              m={materia}
              avance={avance}
              tituloRef={titulo}
              marcar={marcar}
              onMateria={verMateria}
              onPreguntar={() => preguntar(`¿Qué se ve en ${materia.nombre} y qué necesito para cursarla?`)}
            />
          )}

          {panel === "avance" && (
            <section className="avance">
              <h2 ref={titulo} tabIndex={-1}>
                Mi avance
              </h2>
              <Progreso avance={avance} />
              {conAvance ? (
                <>
                  <h3>Podés cursar</h3>
                  <Lista materias={disponibles} avance={avance} onMateria={verMateria} vacia="Con lo que marcaste, no te queda ninguna materia nueva para cursar." />
                  {rendibles.length > 0 && (
                    <>
                      <h3>Podés rendir</h3>
                      <Lista materias={rendibles} avance={avance} onMateria={verMateria} />
                    </>
                  )}
                </>
              ) : (
                <p>Marcá lo que ya regularizaste o aprobaste y el mapa te muestra qué materias tenés habilitadas.</p>
              )}
              {ANIOS.map((a, i) => {
                const del = MATERIAS.filter((m) => m.anio === i + 1);
                const todas = del.every((m) => avance[m.codigo] === "aprobada");
                return (
                  <div key={a} className="anio">
                    <h3>
                      {a}
                      <button
                        type="button"
                        className="texto-boton"
                        onClick={() => cambiarAvance((av) => ({ ...av, ...Object.fromEntries(del.map((m) => [m.codigo, todas ? undefined : "aprobada"])) }))}
                      >
                        {todas ? "Desmarcar todo" : "Aprobé todo"}
                      </button>
                    </h3>
                    <ul>
                      {del.map((m) => (
                        <li key={m.codigo}>
                          <button type="button" className="materia-fila" onClick={() => verMateria(m.codigo)}>
                            <i style={{ background: AREAS[m.area].color }} />
                            {m.nombre}
                          </button>
                          <span className="marcas" role="group" aria-label={`Estado de ${m.nombre}`}>
                            {(["regular", "aprobada"] as const).map((e) => (
                              <button key={e} type="button" aria-pressed={avance[m.codigo] === e} onClick={() => marcar(m.codigo, avance[m.codigo] === e ? undefined : e)}>
                                {e === "regular" ? "Regular" : "Aprobada"}
                              </button>
                            ))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
              <p className="nota">
                Se guarda solo en este navegador.
                {conAvance && (
                  <button type="button" className="texto-boton" onClick={() => cambiarAvance(() => ({}))}>
                    Borrar mi avance
                  </button>
                )}
              </p>
            </section>
          )}

          {panel === "documentos" && (
            <section className="documentos">
              <h2 ref={titulo} tabIndex={-1}>
                Documentos
              </h2>
              <p>Todas las respuestas salen de estas resoluciones.</p>
              <ul>
                {documentos.map((d) => (
                  <li key={d.id}>
                    <a href={`/documentos/${d.id}.pdf`} target="_blank" rel="noreferrer">
                      {d.titulo}
                    </a>
                    <p>{d.resumen}</p>
                    <p className="norma">
                      {d.norma ? `${d.norma}, ` : ""}
                      {d.paginas} páginas
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {panel === "chat" && (
          <div className="pie-charla">
            <Preguntar onPreguntar={preguntar} ocupado={ocupado} atajo ejemplo="Seguí preguntando" />
          </div>
        )}
      </aside>
    </div>
  );
}

/** Los PDF cortan cada renglón al ancho de la hoja: se vuelven a unir los que son una misma frase. */
const acomodar = (t: string) => {
  const l = t.split("\n");
  const corte = Math.max(...l.map((x) => x.length)) * 0.62;
  return l.reduce((s, x, i) => (i === 0 ? x : s + (l[i - 1].length > corte && !/^(?:[●•○-]|ART|[A-Z]\. |\d+[.-] )/.test(x) ? " " : "\n") + x), "");
};

function Respuesta({ turno: t, onMateria, onOtraVez }: { turno: Turno; onMateria: (c: number) => void; onOtraVez: () => void }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const [todas, setTodas] = useState(false);
  const caja = useRef<HTMLElement>(null);
  const citadas = new Set((t.respuesta.match(/\[(\d+(?:\s*,\s*\d+)*)\]/g) ?? []).flatMap((c) => c.match(/\d+/g)!.map(Number)));
  const visibles = t.modo === "modelo" && !todas && citadas.size ? t.fuentes.filter((f) => citadas.has(f.n)) : t.fuentes;
  const cita = (n: number) => {
    if (!t.fuentes.some((f) => f.n === n)) return;
    setAbierta(n);
    requestAnimationFrame(() => caja.current?.querySelector(`[data-fuente="${n}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  return (
    <article className="turno" ref={caja}>
      <h2>{t.pregunta}</h2>
      {t.estado === "buscando" && !t.respuesta && !t.fuentes.length ? (
        <p className="buscando">Buscando en las resoluciones</p>
      ) : t.estado === "error" ? (
        <div className="fallo">
          <p>{t.respuesta}</p>
          <button type="button" className="boton" onClick={onOtraVez}>
            Volver a preguntar
          </button>
        </div>
      ) : (
        <>
          {t.respuesta && <Texto texto={t.respuesta} onCita={cita} onMateria={onMateria} />}
          {t.modo === "documentos" && t.fuentes.length > 0 && (
            <p className="nota">
              {t.motivo === "error"
                ? "El redactor con IA no está disponible en este momento, así que te muestro lo que dicen los documentos."
                : t.abiertas
                  ? "Esto es lo que dicen los documentos, textual."
                  : "Respuesta armada con los datos del plan de estudios."}
            </p>
          )}
          {visibles.length > 0 && (
            <div className="fuentes">
              <h3>{t.abiertas ? "Fragmentos encontrados" : "De dónde sale"}</h3>
              <ol>
                {visibles.map((f) => {
                  const ver = t.abiertas || abierta === f.n;
                  return (
                    <li key={f.n} data-fuente={f.n}>
                      <button type="button" className="fuente" aria-expanded={ver} disabled={t.abiertas} onClick={() => setAbierta(ver ? null : f.n)}>
                        {t.modo === "modelo" && <span className="cita">{f.n}</span>}
                        <span>
                          {f.titulo}, página {f.pagina}
                        </span>
                      </button>
                      {ver && (
                        <div className="fragmento">
                          <p>{acomodar(f.texto)}</p>
                          <a href={`/documentos/${f.doc}.pdf#page=${f.pagina}`} target="_blank" rel="noreferrer">
                            Abrir el PDF en la página {f.pagina}
                          </a>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              {visibles.length < t.fuentes.length && (
                <button type="button" className="texto-boton" onClick={() => setTodas(true)}>
                  Ver los {t.fuentes.length} fragmentos consultados
                </button>
              )}
            </div>
          )}
        </>
      )}
    </article>
  );
}

function Progreso({ avance }: { avance: Avance }) {
  const horas = MATERIAS.reduce((s, m) => s + (avance[m.codigo] === "aprobada" ? m.horas : 0), 0);
  const cuantas = MATERIAS.filter((m) => avance[m.codigo] === "aprobada").length;
  return (
    <div className="progreso">
      <div className="cauce" role="progressbar" aria-valuemin={0} aria-valuemax={HORAS_TOTALES} aria-valuenow={horas} aria-label="Horas aprobadas">
        <span style={{ width: `${(horas / HORAS_TOTALES) * 100}%` }} />
      </div>
      <p>
        {numero(horas)} de {numero(HORAS_TOTALES)} horas, {cuantas} de {MATERIAS.length} materias aprobadas
      </p>
    </div>
  );
}

const ESTADO = { regular: "regularizada", aprobada: "aprobada" };

function Lista({ materias, avance, onMateria, vacia }: { materias: Materia[]; avance: Avance; onMateria: (c: number) => void; vacia?: string }) {
  if (!materias.length) return vacia ? <p>{vacia}</p> : null;
  return (
    <ul className="lista">
      {materias.map((m) => (
        <li key={m.codigo}>
          <button type="button" className="materia-fila" onClick={() => onMateria(m.codigo)}>
            <i style={{ background: AREAS[m.area].color }} />
            <span>
              {m.nombre}
              {avance[m.codigo] && <small> {ESTADO[avance[m.codigo]!]}</small>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

type FichaProps = {
  m: Materia;
  avance: Avance;
  tituloRef: React.RefObject<HTMLHeadingElement | null>;
  marcar: (c: number, e: Estado | undefined) => void;
  onMateria: (c: number) => void;
  onPreguntar: () => void;
};

function Ficha({ m, avance, tituloRef, marcar, onMateria, onPreguntar }: FichaProps) {
  const lista = (cs: number[]) => cs.map((c) => porCodigo.get(c)!);
  const abre = habilita(m.codigo);
  const cadena = rioArriba(m.codigo).size;
  const soloRendir = m.rendir.filter((c) => !m.cursar.includes(c));
  const estado = avance[m.codigo];
  const tema = (contenidos as Record<string, string>)[m.codigo];
  return (
    <section className="ficha">
      <h2 ref={tituloRef} tabIndex={-1}>
        {m.nombre}
      </h2>
      <p className="datos">
        <i style={{ background: AREAS[m.area].color }} />
        {AREAS[m.area].nombre}. {ANIOS[m.anio - 1]}, {m.regimen.toLowerCase()}. {m.semanales} horas por semana, {m.horas} en total. Código 340{m.codigo}.
      </p>
      <div className="estado" role="group" aria-label="Tu situación en la materia">
        {([undefined, "regular", "aprobada"] as const).map((e) => (
          <button key={e ?? "nada"} type="button" aria-pressed={estado === e} onClick={() => marcar(m.codigo, e)}>
            {e === "regular" ? "Regularizada" : e === "aprobada" ? "Aprobada" : "Pendiente"}
          </button>
        ))}
      </div>
      {!estado && m.cursar.length > 0 && puedeCursar(m, avance) && <p className="habilitada">Ya tenés todo para cursarla.</p>}

      <h3>Para cursarla, regularizá</h3>
      {m.cursar.length ? <Lista materias={lista(m.cursar)} avance={avance} onMateria={onMateria} /> : <p>No tiene correlativas.</p>}
      {m.cursar.length > 0 && soloRendir.length === 0 && <p>Para rendirla, {m.cursar.length > 1 ? "esas mismas materias tienen" : "esa misma materia tiene"} que estar aprobada{m.cursar.length > 1 ? "s" : ""}.</p>}
      {soloRendir.length > 0 && (
        <>
          <h3>Para rendirla, aprobá las anteriores y también</h3>
          <Lista materias={lista(soloRendir)} avance={avance} onMateria={onMateria} />
        </>
      )}
      {cadena > m.cursar.length && <p>Contando toda la cadena, hay {cadena} materias antes de esta.</p>}

      <h3>Qué habilita</h3>
      {abre.length ? <Lista materias={lista(abre)} avance={avance} onMateria={onMateria} /> : <p>Ninguna otra materia la pide para cursar.</p>}

      {tema && !/^34042[79]|^427|^429|^535/.test(String(m.codigo)) && (
        <>
          <h3>Contenidos mínimos</h3>
          <p>{tema}</p>
        </>
      )}
      <button type="button" className="boton" onClick={onPreguntar}>
        Preguntar por esta materia
      </button>
    </section>
  );
}
