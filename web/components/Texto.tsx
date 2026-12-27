import { MATERIAS } from "@/lib/plan";
import type { ReactNode } from "react";

const nombres = [...MATERIAS].sort((a, b) => b.nombre.length - a.nombre.length);
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TROZOS = new RegExp(`(\\*\\*[^*]+\\*\\*|\\[\\d+(?:\\s*,\\s*\\d+)*\\]|(?:${nombres.map((m) => escapar(m.nombre)).join("|")})(?![\\wáéíóú]))`, "g");
const porNombre = new Map(MATERIAS.map((m) => [m.nombre, m.codigo]));

type Props = { texto: string; onCita: (n: number) => void; onMateria: (codigo: number) => void };

/** Markdown mínimo: párrafos, listas, negrita, citas [n] y nombres de materias como enlaces al mapa. */
export default function Texto({ texto, onCita, onMateria }: Props) {
  const enLinea = (s: string, clave = ""): ReactNode[] =>
    s.split(TROZOS).map((t, i) => {
      if (!t) return null;
      const k = `${clave}${i}`;
      if (t.startsWith("**") && t.endsWith("**") && t.length > 4) return <strong key={k}>{enLinea(t.slice(2, -2), `${k}-`)}</strong>;
      if (/^\[\d/.test(t))
        return t.match(/\d+/g)!.map((n) => (
          <button key={`${k}-${n}`} type="button" className="cita" onClick={() => onCita(Number(n))} aria-label={`Ver la fuente ${n}`}>
            {n}
          </button>
        ));
      const codigo = porNombre.get(t);
      if (codigo)
        return (
          <button key={k} type="button" className="enlace-materia" onClick={() => onMateria(codigo)}>
            {t}
          </button>
        );
      return t;
    });

  const bloques: ReactNode[] = [];
  let lista: { orden: boolean; items: string[] } | null = null;
  const cerrar = () => {
    if (!lista) return;
    const L = lista.orden ? "ol" : "ul";
    bloques.push(
      <L key={bloques.length}>
        {lista.items.map((it, i) => (
          <li key={i}>{enLinea(it)}</li>
        ))}
      </L>,
    );
    lista = null;
  };
  for (const cruda of texto.split("\n")) {
    const l = cruda.trim();
    const v = /^(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(l);
    if (v) {
      const orden = Boolean(v[1]);
      if (lista && (lista as { orden: boolean }).orden !== orden) cerrar();
      lista ??= { orden, items: [] };
      lista.items.push(v[2]);
    } else if (l) {
      cerrar();
      bloques.push(<p key={bloques.length}>{enLinea(l.replace(/^#+\s*/, ""))}</p>);
    }
  }
  cerrar();
  return <div className="texto">{bloques}</div>;
}
