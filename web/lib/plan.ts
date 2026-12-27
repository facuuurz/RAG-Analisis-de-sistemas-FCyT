// Plan de estudios de la Licenciatura en Sistemas de Información.
// Fuente: Res. CS N° 397-10 (régimen de correlatividades) y Res. ME 3692-21.

export type Area = "sistemas" | "computacion" | "exactas" | "sociales";

export type Materia = {
  codigo: number; // últimos tres dígitos, como los usa el plan
  nombre: string;
  anio: 1 | 2 | 3 | 4 | 5;
  area: Area;
  regimen: "Anual" | "Primer cuatrimestre" | "Segundo cuatrimestre";
  semanales: number;
  horas: number;
  /** Tienen que estar al menos regularizadas para cursar. */
  cursar: number[];
  /** Tienen que estar aprobadas para rendir. */
  rendir: number[];
  /** Posición en el mapa: x va del primer año al último, y cruza el cauce. */
  x: number;
  y: number;
};

export const AREAS: Record<Area, { nombre: string; color: string }> = {
  sistemas: { nombre: "Sistemas", color: "#ff4b3a" },
  computacion: { nombre: "Computación", color: "#ffffff" },
  exactas: { nombre: "Ciencias Exactas", color: "#19d3a2" },
  sociales: { nombre: "Ciencias Sociales", color: "#f3a6ff" },
};

type Fila = [number, string, Area, "A" | "C1" | "C2", number, number, number[], number[]?];

const S: Area = "sistemas";
const C: Area = "computacion";
const X: Area = "exactas";
const H: Area = "sociales";

const SEGUNDO = [208, 209, 210, 211, 212, 213];

const FILAS: Fila[] = [
  [101, "Sistemas y Organizaciones", S, "A", 4, 128, []],
  [102, "Fundamentos de Programación", C, "A", 5, 160, []],
  [103, "Cálculo Diferencial e Integral", X, "A", 4, 128, []],
  [104, "Lógica y Álgebra", X, "A", 4, 128, []],
  [105, "Lecto-Comprensión en Inglés", H, "A", 2, 64, []],
  [106, "Derechos Humanos y Tecnología", H, "C1", 2, 32, []],
  [107, "Fundamentos de Computación", C, "C2", 3, 48, []],

  [208, "Ingeniería de Software I", S, "A", 5, 160, [101, 102]],
  [209, "Algoritmos y Estructuras de Datos", C, "A", 4, 128, [102, 104]],
  [210, "Programación Orientada a Objetos", C, "A", 5, 160, [102, 105, 107]],
  [211, "Matemática Discreta", X, "A", 3, 96, [104]],
  [212, "Ecuaciones Diferenciales y Cálculo Multivariado", X, "C1", 6, 96, [103]],
  [213, "Arquitectura de Computadoras", C, "C2", 6, 96, [102, 107]],

  [314, "Ingeniería de Software II", S, "A", 5, 160, [208, 209, 210]],
  [315, "Bases de Datos", S, "A", 4, 128, [209, 210, 211]],
  [316, "Sistemas Operativos", C, "A", 4, 128, [209, 211, 213]],
  [317, "Probabilidad y Estadística", X, "A", 3, 96, [211, 212]],
  [318, "Paradigmas y Lenguajes", C, "C1", 4, 64, [209, 210, 213]],
  [319, "Ética Profesional", H, "C1", 3, 48, [106, 208]],
  [320, "Programación Avanzada", C, "C2", 4, 64, [209, 210]],
  [321, "Taller de Integración", S, "C2", 3, 48, SEGUNDO, [...SEGUNDO, 314, 315, 316, 317, 318, 319, 320]],

  [422, "Inteligencia Artificial", C, "A", 3, 96, [315, 317, 318]],
  [423, "Bases de Datos Avanzadas", S, "A", 5, 160, [315, 320]],
  [424, "Comunicaciones y Redes", C, "A", 5, 160, [316, 317]],
  [425, "Metodología de la Investigación", H, "A", 3, 96, [208, 317]],
  [426, "Investigación Operativa", X, "C1", 3, 48, [317]],
  [427, "Optativa 1", S, "C1", 3, 48, [314, 315, 320, 321]],
  [428, "Computación Avanzada", C, "C2", 3, 48, [315, 316]],
  [429, "Optativa 2", C, "C2", 3, 48, [316, 318, 320]],

  [530, "Seguridad y Auditoría", S, "A", 4, 128, [319, 424]],
  [531, "Administración de Recursos", S, "A", 5, 160, [423, 424]],
  [532, "Teoría de Computabilidad", C, "A", 5, 160, [318, 423, 424]],
  [533, "Tesina de Grado", S, "A", 5, 160, [423, 424, 425], [423, 424, 425, 530, 531, 532, 534, 535]],
  [534, "Interfaz Hombre Máquina", S, "C1", 4, 64, [320, 428]],
  [535, "Optativa 3", S, "C2", 3, 48, [423]],
];

// Orden vertical por año, elegido para que se crucen lo menos posible.
const ORDEN: number[][] = [
  [101, 106, 105, 102, 107, 104, 103],
  [208, 210, 209, 213, 211, 212],
  [319, 314, 320, 321, 315, 318, 316, 317],
  [427, 423, 429, 428, 422, 424, 425, 426],
  [535, 531, 534, 532, 530],
];
const COLUMNA = [-52, -27, -1, 25, 48];

function posicion(codigo: number): { x: number; y: number } {
  if (codigo === 533) return { x: 66, y: 1 };
  const a = Math.floor(codigo / 100) - 1;
  const fila = ORDEN[a];
  const i = fila.indexOf(codigo);
  const alto = a === 4 ? 44 : 52;
  const paso = alto / (fila.length - 1);
  // Los nodos se escalonan para que los nombres respiren.
  const zig = i % 2 === 0 ? -4.2 : 4.2;
  const azar = Math.sin(codigo * 12.9898) * 1.3;
  return { x: COLUMNA[a] + zig + azar, y: (i - (fila.length - 1) / 2) * paso + azar * 0.7 };
}

const REGIMEN = { A: "Anual", C1: "Primer cuatrimestre", C2: "Segundo cuatrimestre" } as const;

export const MATERIAS: Materia[] = FILAS.map(
  ([codigo, nombre, area, reg, semanales, horas, cursar, rendir]) => ({
    codigo,
    nombre,
    anio: Math.floor(codigo / 100) as Materia["anio"],
    area,
    regimen: REGIMEN[reg],
    semanales,
    horas,
    cursar,
    rendir: rendir ?? cursar,
    ...posicion(codigo),
  }),
);

export const HORAS_TOTALES = 3584;
export const porCodigo = new Map(MATERIAS.map((m) => [m.codigo, m]));
export const habilita = (codigo: number) =>
  MATERIAS.filter((m) => m.cursar.includes(codigo)).map((m) => m.codigo);

export function rioArriba(codigo: number): Set<number> {
  const vistos = new Set<number>();
  const pila = [...(porCodigo.get(codigo)?.cursar ?? [])];
  while (pila.length) {
    const c = pila.pop()!;
    if (vistos.has(c)) continue;
    vistos.add(c);
    pila.push(...porCodigo.get(c)!.cursar);
  }
  return vistos;
}

export function rioAbajo(codigo: number): Set<number> {
  const vistos = new Set<number>();
  const pila = habilita(codigo);
  while (pila.length) {
    const c = pila.pop()!;
    if (vistos.has(c)) continue;
    vistos.add(c);
    pila.push(...habilita(c));
  }
  return vistos;
}

export type Estado = "regular" | "aprobada";
export type Avance = Record<number, Estado | undefined>;

export const puedeCursar = (m: Materia, a: Avance) => !a[m.codigo] && m.cursar.every((c) => a[c]);
export const puedeRendir = (m: Materia, a: Avance) =>
  a[m.codigo] === "regular" && m.rendir.every((c) => a[c] === "aprobada");

// ── Reconocer materias dentro de un texto ───────────────────────────────

export const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const APODOS: [string, number][] = [
  ["ingenieria en software 1", 208], ["ingenieria de software 1", 208], ["ingenieria 1", 208], ["software 1", 208],
  ["ingenieria en software 2", 314], ["ingenieria de software 2", 314], ["ingenieria 2", 314], ["software 2", 314],
  ["algoritmos", 209], ["poo", 210], ["objetos", 210], ["discreta", 211], ["ecuaciones diferenciales", 212], ["calculo multivariado", 212],
  ["arquitectura", 213], ["base de datos avanzadas", 423], ["base de datos avanzada", 423], ["bases de datos avanzada", 423], ["bda", 423],
  ["base de datos", 315], ["bdd", 315], ["operativos", 316], ["probabilidad", 317], ["estadistica", 317], ["paradigmas", 318],
  ["etica", 319], ["taller integrador", 321], ["ia", 422], ["comunicaciones", 424], ["redes", 424], ["metodologia", 425],
  ["operativa", 426], ["auditoria", 530], ["computabilidad", 532], ["tesina", 533], ["tesis", 533], ["interfaz hombre maquina", 534],
  ["calculo", 103], ["algebra", 104], ["logica", 104], ["ingles", 105], ["derechos humanos", 106],
];

const NOMBRES: [string, number][] = [
  ...MATERIAS.map((m): [string, number] => [normalizar(m.nombre), m.codigo]),
  ...APODOS,
].sort((a, b) => b[0].length - a[0].length);

const SOLO_NOMBRES = NOMBRES.filter(([n]) => n.length > 9 && n.includes(" "));

/** `estricto` usa solo nombres largos: sirve para leer respuestas, donde un apodo suelto confunde. */
export function materiasEn(texto: string, estricto = false): number[] {
  let t = ` ${normalizar(texto)} `;
  const halladas: [number, number][] = [];
  for (const [n, codigo] of estricto ? SOLO_NOMBRES : NOMBRES) {
    const clave = ` ${n} `;
    let i = t.indexOf(clave);
    while (i >= 0) {
      halladas.push([i, codigo]);
      t = t.slice(0, i + 1) + "#".repeat(n.length) + t.slice(i + 1 + n.length);
      i = t.indexOf(clave);
    }
  }
  return [...new Set(halladas.sort((a, b) => a[0] - b[0]).map(([, c]) => c))];
}
