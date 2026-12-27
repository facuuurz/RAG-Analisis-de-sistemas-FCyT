import * as THREE from "three";
import { MATERIAS, porCodigo } from "./plan";

// Geometría del delta. La usan el mapa y herramientas/terreno.ts, que dibuja
// la piedra: si cambia algo acá, hay que volver a hornear las imágenes.

export const X0 = -95, X1 = 115, Z0 = -82, Z1 = 82;
export const ANCHO = X1 - X0, ALTO = Z1 - Z0;
export const COSTA = 84;

export type Cauce = { de: number; a: number; soloRendir: boolean; puntos: THREE.Vector2[]; ancho: number };

export const azar = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const suave = (a: number, b: number, k: number) => a + (b - a) * k;

export function serpentear(ax: number, ay: number, bx: number, by: number, semilla: number, amp: number, n = 56) {
  const pts: THREE.Vector2[] = [];
  const tiron = (bx - ax) * 0.46;
  const f1 = 2 + Math.floor(azar(semilla) * 2), f2 = 5 + Math.floor(azar(semilla + 9) * 3);
  const s1 = azar(semilla + 3) > 0.5 ? 1 : -1, fase = azar(semilla + 5) * 6.28;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const x = u * u * u * ax + 3 * u * u * t * (ax + tiron) + 3 * u * t * t * (bx - tiron) + t * t * t * bx;
    const y = u * u * u * ay + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * by;
    const env = Math.sin(Math.PI * t);
    const m = env * amp * (s1 * Math.sin(t * Math.PI * f1 * 2) + 0.22 * Math.sin(t * Math.PI * f2 + fase));
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
    pts.push(new THREE.Vector2(x - (dy / l) * m, y + (dx / l) * m));
  }
  return pts;
}

export function trazarCauces(): Cauce[] {
  const c: Cauce[] = [];
  for (const m of MATERIAS) {
    for (const de of new Set([...m.cursar, ...(m.codigo === 533 ? m.rendir : [])])) {
      const o = porCodigo.get(de)!;
      c.push({
        de,
        a: m.codigo,
        soloRendir: !m.cursar.includes(de),
        puntos: serpentear(o.x, o.y, m.x, m.y, de * 7 + m.codigo, 0.75),
        ancho: 0.2 + (o.horas / 160) * 0.38,
      });
    }
  }
  return c;
}
