import indice from "./generado/indice.json";
import { normalizar, materiasEn, porCodigo } from "./plan";

export type Fragmento = { d: string; p: number; t: string };
export type Fuente = { n: number; doc: string; titulo: string; norma: string; pagina: number; texto: string; url?: string };

const VACIAS = new Set(
  "a al algo como con cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde el ella en entre era es esa ese eso esta estan este esto fue ha hace hacer hay la las le les lo los me mi mis muy no nos o para pero por porque puede puedo que quien se ser si sin sobre son su sus tambien te tener tengo tiene tienen tu un una uno unas unos y ya yo necesito hacen dan sirve paso pasa quiero saber decime contame gracias hola buenas dias tardes cuentame sabes podes carrera facultad materia materias".split(" "),
);

// Palabras que usan los estudiantes y cómo las escriben las resoluciones.
const EQUIVALE: Record<string, string> = {
  nota: "calificacion escala cuantitativa sobresaliente concepto",
  notas: "calificacion escala",
  aprobar: "aprobacion calificacion aprobado",
  apruebo: "aprobacion escala sobresaliente",
  aprueba: "aprobacion escala calificacion cuantitativa sobresaliente concepto",
  aprueban: "aprobacion escala calificacion cuantitativa sobresaliente concepto",
  falta: "asistencia requerimientos planificacion catedra",
  faltas: "asistencia requerimientos planificacion catedra",
  faltar: "asistencia requerimientos planificacion catedra",
  veces: "instancias examinadoras consecutivas regularidad",
  rindo: "examenes finales mesas",
  decano: "intervencion esp abog",
  dar: "",
  promocionar: "promocional promocion coloquio",
  promociono: "promocional promocion coloquio",
  regularidad: "regular condicion instancias examinadoras",
  vence: "expira regularidad plazo",
  dura: "duracion plazo mantendra",
  mesa: "examenes finales turnos",
  mesas: "examenes finales turnos ordinarias especiales",
  finales: "examenes mesas",
  libre: "condicion libre examen",
  optativa: "optativas listado nomina taxativa",
  optativas: "listado nomina taxativa",
  electivas: "optativas nomina",
  inscribirme: "ingreso requisitos preinscripcion documentacion",
  inscribir: "inscripcion ingreso preinscripcion",
  anotarme: "inscripcion ingreso preinscripcion",
  requisitos: "ingreso documentacion",
  papeles: "documentacion ingreso",
  equivalencia: "equivalencias",
  incumbencias: "alcances planificar evaluar proyectos",
  trabajar: "alcances perfil incumbencias",
  recibirme: "titulo diploma egresen",
  sede: "sedes extensiones aulicas",
  sedes: "sedes extensiones aulicas presencia territorial",
  recursar: "baja regularidad recursarlo",
  practica: "practica profesional supervisada",
  pps: "practica profesional supervisada",
  virtual: "distancia moodle campus sincronicos",
  duplicado: "duplicado diploma perdida robo",
};

function raiz(w: string): string {
  if (w.length < 5) return w;
  return w
    .replace(/(amientos?|imientos?)$/, "")
    .replace(/(aciones|acion|iciones|icion)$/, "")
    .replace(/(mente|idades|idad)$/, "")
    .replace(/(ando|iendo|ados|adas|idos|idas|ado|ada|ido|ida)$/, "")
    .replace(/(arse|erse|irse|ar|er|ir)$/, "")
    .replace(/(es|s)$/, "")
    .replace(/[aeio]$/, "");
}

const palabras = (s: string) =>
  normalizar(s)
    .split(" ")
    .filter((w) => w.length > 1 && !VACIAS.has(w))
    .map(raiz)
    .filter((w) => w.length > 1);

type Doc = { f: Fragmento; tf: Map<string, number>; largo: number; codigos: Set<number> };

const { documentos, fragmentos } = indice as {
  documentos: { id: string; titulo: string; norma: string; paginas: number }[];
  fragmentos: Fragmento[];
};
const infoDoc = new Map(documentos.map((d) => [d.id, d]));

const docs: Doc[] = fragmentos.map((f) => {
  const ws = palabras(`${infoDoc.get(f.d)?.titulo ?? ""} ${f.t}`);
  const tf = new Map<string, number>();
  for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + 1);
  return { f, tf, largo: ws.length, codigos: new Set(materiasEn(f.t, true)) };
});
const medio = docs.reduce((s, d) => s + d.largo, 0) / docs.length;
const df = new Map<string, number>();
for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) ?? 0) + 1);
const idf = (w: string) => Math.log(1 + (docs.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));

const PISO = 3.2;

/** BM25 con raíces en español, sinónimos de pasillo y un empujón si nombra la materia. */
export function buscar(pregunta: string, k = 8): Fuente[] {
  const pesos = new Map<string, number>();
  for (const w of palabras(pregunta)) pesos.set(w, 1);
  for (const w of normalizar(pregunta).split(" "))
    for (const e of palabras(EQUIVALE[w] ?? "")) if (!pesos.has(e)) pesos.set(e, 0.55);
  const codigos = materiasEn(pregunta);
  for (const c of codigos) for (const w of palabras(porCodigo.get(c)!.nombre)) pesos.set(w, 1);

  const puntuados = docs
    .map((d) => {
      let s = 0;
      for (const [w, peso] of pesos) {
        const tf = d.tf.get(w);
        if (tf) s += peso * idf(w) * ((tf * 2.3) / (tf + 1.3 * (0.35 + (0.65 * d.largo) / medio)));
      }
      for (const c of codigos) if (d.codigos.has(c)) s *= 1.25;
      const ficha = /^C[oó]digo: 340(\d{3})/.exec(d.f.t);
      if (ficha && codigos.length) s *= codigos.includes(Number(ficha[1])) ? 1.6 : 0.6;
      // El reglamento y el plan mandan sobre el plan de gestión cuando hay empate.
      if (d.f.d === "plan-de-gestion-2026") s *= 0.8;
      return { d, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  // Una sola palabra común que coincide de casualidad no es una respuesta.
  if ((puntuados[0]?.s ?? 0) < PISO) return [];

  // Las dos resoluciones ministeriales repiten párrafos: no gastar lugar en copias.
  const elegidos: typeof puntuados = [];
  for (const x of puntuados) {
    if (elegidos.length >= k || x.s < (puntuados[0]?.s ?? 0) * 0.22) break;
    const copia = elegidos.some((e) => {
      let comunes = 0;
      for (const w of x.d.tf.keys()) if (e.d.tf.has(w)) comunes++;
      return comunes / Math.min(x.d.tf.size, e.d.tf.size) > 0.86;
    });
    if (!copia) elegidos.push(x);
  }
  return elegidos.map(({ d }, i) => ({
    n: i + 1,
    doc: d.f.d,
    titulo: infoDoc.get(d.f.d)?.titulo ?? d.f.d,
    norma: infoDoc.get(d.f.d)?.norma ?? "",
    pagina: d.f.p,
    texto: d.f.t,
  }));
}
