// Lee los PDF de ../Datos, los parte en fragmentos y escribe:
//   lib/generado/indice.json      fragmentos con documento y página
//   lib/generado/contenidos.json  contenidos mínimos por materia
//   public/documentos/*.pdf       copias con nombre limpio para enlazar a la página
import { readdir, readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDocumentProxy } from "unpdf";
import { DOCUMENTOS } from "../lib/documentos.mjs";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const datos = path.resolve(raiz, "..", "Datos");
const salida = path.join(raiz, "lib", "generado");
const publicos = path.join(raiz, "public", "documentos");

const LARGO = 1100;
const SOLAPE = 150;

if (!existsSync(datos)) throw new Error(`No encuentro la carpeta de PDF: ${datos}`);
await mkdir(salida, { recursive: true });
await mkdir(publicos, { recursive: true });

function lineasDePagina(items) {
  // Agrupa los trozos de texto por renglón según su altura en la hoja.
  const renglones = [];
  for (const it of items) {
    if (!it.str) continue;
    const [, , , , x, y] = it.transform;
    let r = renglones.find((k) => Math.abs(k.y - y) < 3);
    if (!r) renglones.push((r = { y, trozos: [] }));
    r.trozos.push({ x, fin: x + it.width, str: it.str });
  }
  renglones.sort((a, b) => b.y - a.y);
  return renglones
    .map((r) => {
      r.trozos.sort((a, b) => a.x - b.x);
      let s = "";
      let fin = null;
      for (const t of r.trozos) {
        if (fin !== null && t.x - fin > 1.2 && !s.endsWith(" ") && !t.str.startsWith(" ")) s += " ";
        s += t.str;
        fin = t.fin;
      }
      return s.replace(/[\u200b\u00ad]/g, "").replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

const RUIDO = [
  /^Aqu[ií] tienes la transcripci[oó]n/i,
  /^FCyT$/,
  /^Facultad de Ciencia y Tecnolog[ií]a$/,
  /^RESOLUCI[OÓ]N CD - FCYT N°/i,
  /^Plan de Gesti[oó]n Institucional 2026-2029 -\d+-$/,
  /^Digitally signed by/i,
  /^\d{1,2}$/,
  /^[.\s]+$/,
  /\.{8,}/, // renglones de índice y líneas para completar
];

function partir(texto) {
  const trozos = [];
  let resto = texto;
  while (resto.length > LARGO) {
    let corte = -1;
    for (const sep of ["\n\n", ".\n", "\n", ". ", " "]) {
      const i = resto.lastIndexOf(sep, LARGO);
      if (i > LARGO * 0.5) {
        corte = i + sep.length;
        break;
      }
    }
    if (corte < 0) corte = LARGO;
    trozos.push(resto.slice(0, corte));
    let desde = Math.max(0, corte - SOLAPE);
    const pausa = resto.slice(desde, corte).search(/[.\n]\s*/);
    desde = pausa >= 0 ? desde + pausa + 1 : corte;
    resto = resto.slice(Math.min(desde, corte));
  }
  if (resto.trim()) trozos.push(resto);
  return trozos;
}

const fragmentos = [];
const documentos = [];
const contenidos = {};
const textoPlan = {};

const archivos = (await readdir(datos)).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
for (const archivo of archivos) {
  const conocido = DOCUMENTOS.find((d) => d.patron.test(archivo));
  const base = archivo.replace(/\.pdf$/i, "");
  const doc = conocido ?? {
    id: base.normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase(),
    titulo: base,
    norma: "",
    resumen: "",
  };
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(path.join(datos, archivo))));
  let completo = "";
  const inicios = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const { items } = await (await pdf.getPage(p)).getTextContent();
    const texto = lineasDePagina(items)
      .filter((l) => !RUIDO.some((r) => r.test(l)))
      .join("\n");
    inicios.push(completo.length);
    completo += texto + "\n";
  }
  // Página que ocupa la mayor parte del fragmento, no la del primer renglón.
  const paginaDe = (pos) => {
    let p = 0;
    while (p + 1 < inicios.length && inicios[p + 1] <= pos) p++;
    return p + 1;
  };

  // Cada artículo, materia o título abre un fragmento propio.
  const cortes = [0];
  for (const m of completo.matchAll(/\n(?=(?:ART[IÍ]CULO \d+|Art[ií]culo \d+|C[oó]digo: 340\d{3}\n|Cap[ií]tulo [IVX]+:|\d\. [A-ZÁÉÍÓÚ ]{8,}\n|(?:PRIMER|SEGUNDO|TERCER|CUARTO|QUINTO) A[ÑN]O|Listado de Materias|ALCANCES DEL TÍTULO|\d\.\d\.? [A-ZÁÉÍÓÚ][a-záéíóú]+ |Otro requisito|OTRO REQUISITO))/g))
    cortes.push(m.index + 1);
  cortes.push(completo.length);
  for (let i = 0; i < cortes.length - 1; i++) {
    const seccion = completo.slice(cortes[i], cortes[i + 1]);
    let cursor = cortes[i];
    for (const t of partir(seccion)) {
      const pos = completo.indexOf(t, Math.max(0, cursor - SOLAPE - 5));
      cursor = pos >= 0 ? pos + t.length : cursor + t.length;
      const limpio = t.trim();
      if (limpio.length < 60 || (limpio.match(/\.{6,}/g)?.join("").length ?? 0) > limpio.length * 0.15) continue;
      const inicio = pos >= 0 ? pos : cursor - t.length;
      fragmentos.push({ d: doc.id, p: paginaDe(inicio + Math.min(40, t.length / 2)), t: limpio });
    }
  }

  if (/^plan-2010/.test(doc.id)) textoPlan[doc.id] = completo;

  await copyFile(path.join(datos, archivo), path.join(publicos, `${doc.id}.pdf`));
  documentos.push({ id: doc.id, titulo: doc.titulo, norma: doc.norma, resumen: doc.resumen, paginas: pdf.numPages });
}

// Las dos partes del plan se leen juntas: Algoritmos quedó cortada entre un PDF y el otro.
const plan = Object.keys(textoPlan).sort().map((k) => textoPlan[k]).join("\n");
for (const m of plan.matchAll(/C[oó]digo: 340(\d{3})\nAsignatura:[\s\S]*?Modalidad: [^\n]*\n([\s\S]*?)(?=\nC[oó]digo: 340|\nListado de|\n\d\.\d|\nCARGA HORARIA|$)/gi)) {
  const texto = m[2].replace(/\n/g, " ").replace(/\s+/g, " ").trim();
  if (texto.length > 40 && !contenidos[m[1]]) contenidos[m[1]] = texto.slice(0, 1400);
}

const orden = DOCUMENTOS.map((d) => d.id);
documentos.sort((a, b) => (orden.indexOf(a.id) + 99) % 99 - (orden.indexOf(b.id) + 99) % 99);
await writeFile(path.join(salida, "indice.json"), JSON.stringify({ documentos, fragmentos }));
await writeFile(path.join(salida, "documentos.json"), JSON.stringify(documentos));
await writeFile(path.join(salida, "contenidos.json"), JSON.stringify(contenidos));
console.log(`Índice listo: ${documentos.length} documentos, ${fragmentos.length} fragmentos, contenidos de ${Object.keys(contenidos).length} materias.`);
