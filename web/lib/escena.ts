import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AREAS, MATERIAS, porCodigo, type Avance } from "./plan";
import { ALTO, ANCHO, X0, X1, Z0, Z1, suave, trazarCauces } from "./cauces";

// El plan como un delta tallado en lapislázuli, con los ríos en oro. Cada
// correlatividad es un cauce que corre de una materia a la que habilita.
//
// La piedra es una imagen ya dibujada (ver herramientas/hornear.py). Acá solo
// se mueven la cámara, las materias y la corriente, y se dibuja lo justo.

export type Foco = { sel: number | null; arriba: Set<number>; abajo: Set<number>; citadas: Set<number> };
export type Vista = "inicio" | "mapa";

const N = MATERIAS.length;
const LEGIBLE = 6.6; // píxeles por unidad para que los nombres no se encimen
const COLUMNAS = [-52, -27, -1, 25, 48];
const PUESTO = new Map(MATERIAS.map((m, i) => [m.codigo, i]));
const RADIO = MATERIAS.map((m) => (m.codigo === 533 ? 1.35 : 0.78) + (m.horas / 160) * 0.62);

// Escalones de calidad: cuántos píxeles se dibujan por cada píxel de pantalla.
const NIVELES = [1.5, 1, 0.75, 0.55];
const NIVEL_GUARDADO = "mapa.nivel";

async function cargarPiedra(lado: 2048 | 4096) {
  const r = await fetch(`/mapa/piedra-${lado}.webp`);
  if (!r.ok) throw new Error(`No se pudo bajar la piedra: ${r.status}`);
  // createImageBitmap descomprime fuera del hilo principal.
  const t = new THREE.Texture(await createImageBitmap(await r.blob()));
  t.flipY = false;
  // Más allá del borde la piedra sigue en espejo, para pantallas muy altas.
  t.wrapT = THREE.MirroredRepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export class Mapa {
  private renderer: THREE.WebGLRenderer;
  private escena = new THREE.Scene();
  private camara = new THREE.PerspectiveCamera(32, 1, 1, 900);
  private cauces = trazarCauces();
  private tierra!: THREE.ShaderMaterial;
  private agua!: THREE.ShaderMaterial;
  private gemas!: { estado: THREE.InstancedBufferAttribute; marcas: THREE.InstancedBufferAttribute; tiempo: THREE.IUniform<number> };
  private brillo = new Float32Array(N).fill(1);
  private etiquetas = new Map<number, HTMLElement>();
  private luz: number[] = this.cauces.map(() => 0);
  private luzMeta: number[] = this.cauces.map(() => 0);
  private tono: number[] = this.cauces.map(() => 0);
  private rig = { x: 6, z: 1, d: 92, pitch: 0.98, yaw: -0.5, corrX: 0, corrY: 0 };
  private meta = { ...this.rig };
  private penumbra = 0;
  private penumbraMeta = 0;
  private vivos = new Set<number>();
  private conMarcas = false;
  private vista: Vista = "inicio";
  private margen = { derecha: 0, abajo: 0, arriba: 0 };
  private foco: Foco = { sel: null, arriba: new Set(), abajo: new Set(), citadas: new Set() };
  private w = 1;
  private h = 1;
  private cuadro = 0;
  private antes = 0;
  private ultimo = 0;
  private t = 0;
  private nivel = 0;
  private ritmo = 16;
  private muestras = 0;
  private fijo = false; // el equipo no da para animar: se dibuja solo cuando algo cambia
  private pendiente = true;
  private despierto = 0;
  private fina = false;
  private menosMovimiento = matchMedia("(prefers-reduced-motion: reduce)");
  private arrastrando = false;
  private libre = false; // la persona movió el mapa a mano
  private muerto = false;
  private limpiar: (() => void)[] = [];
  private v = new THREE.Vector3();

  /** Prepara todo sin trabar la página y recién ahí empieza a dibujar. */
  static async crear(lienzo: HTMLCanvasElement) {
    const piedra = cargarPiedra(2048);
    const m = new Mapa(lienzo);
    try {
      m.tierra.uniforms.uB.value = await piedra;
      await m.renderer.compileAsync(m.escena, m.camara);
    } catch (e) {
      m.destruir();
      throw e;
    }
    m.renderer.initTexture(m.tierra.uniforms.uB.value);
    m.apuntar(true);
    m.asentar();
    m.dibujar();
    m.cuadro = requestAnimationFrame(m.ciclo);
    return m;
  }

  private constructor(private lienzo: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: devicePixelRatio < 1.5, powerPreference: "high-performance", stencil: false });
    this.renderer.setClearColor(0x001a2f, 1);
    this.elegirNivel();
    this.crearTierra();
    this.crearAgua();
    this.crearGemas();
    this.escuchar();
    this.medir();
  }

  private elegirNivel() {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const placa = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    // Sin aceleración gráfica todo lo dibuja el procesador: se va directo a lo más liviano.
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(placa)) {
      this.nivel = 2;
      this.fijo = true;
      return;
    }
    try {
      const n = Number(sessionStorage.getItem(NIVEL_GUARDADO));
      if (n > 0 && n <= NIVELES.length) {
        this.nivel = Math.min(n, NIVELES.length - 1);
        this.fijo = n === NIVELES.length;
      }
    } catch {}
  }

  private crearTierra() {
    this.tierra = new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: { uB: { value: null }, uPen: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv2; void main(){ vec4 p=modelMatrix*vec4(position,1.); vUv2=(p.xz-vec2(${X0}.,${Z0}.))/vec2(${ANCHO}.,${ALTO}.); gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: /* glsl */ `varying vec2 vUv2; uniform sampler2D uB; uniform float uPen;
        void main(){
          vec3 c=texture2D(uB,vec2(clamp(vUv2.x,.001,.999),vUv2.y)).rgb;
          c=mix(c,mix(vec3(dot(c,vec3(.3,.5,.2))),c,.7)*vec3(.40,.44,.48),uPen);
          vec2 q=abs(vUv2-.5)*2.;
          gl_FragColor=vec4(mix(c,vec3(.0,.10,.185),max(smoothstep(.86,1.,q.x),smoothstep(1.5,1.9,q.y))),1.);
        }`,
    });
    const plano = new THREE.PlaneGeometry(ANCHO * 1.9, ALTO * 3);
    plano.rotateX(-Math.PI / 2);
    const malla = new THREE.Mesh(plano, this.tierra);
    malla.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    this.escena.add(malla);
  }

  private crearAgua() {
    const partes = this.cauces.map((e, id) => {
      const n = e.puntos.length;
      const pos: number[] = [], uv: number[] = [], ids: number[] = [], idx: number[] = [];
      let largo = 0;
      const medio = e.ancho * 0.5 + 0.5;
      for (let i = 0; i < n; i++) {
        const a = e.puntos[Math.max(0, i - 1)], b = e.puntos[Math.min(n - 1, i + 1)], p = e.puntos[i];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        if (i) largo += p.distanceTo(e.puntos[i - 1]);
        for (const s of [-1, 1]) {
          pos.push(p.x - (dy / l) * medio * s, 0.12, p.y + (dx / l) * medio * s);
          uv.push(largo, s);
          ids.push(id);
        }
        if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute("aId", new THREE.Float32BufferAttribute(ids, 1));
      g.setIndex(idx);
      return g;
    });
    const N = this.cauces.length;
    this.agua = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 }, uLuz: { value: this.luz }, uTono: { value: this.tono }, uPen: { value: 0 } },
      vertexShader: /* glsl */ `attribute float aId; varying vec2 vU; varying float vL,vC,vS; uniform float uLuz[${N}]; uniform float uTono[${N}];
        void main(){ int i=int(aId+.5); vL=uLuz[i]; vC=uTono[i]; vS=aId; vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vU; varying float vL,vC,vS; uniform float uT,uPen; 
        float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
        void main(){
          float u=vU.x-uT*(2.1+vL*3.4), v=abs(vU.y);
          float hebra=vn(vec2(u*.55+vS*17.,vU.y*3.+vS))*vn(vec2(u*1.5+vS*5.,vU.y*5.));
          float espuma=smoothstep(.3,.62,hebra)*(1.-smoothstep(.25,.62,v));
          float nucleo=1.-smoothstep(.1,.55,v), halo=1.-smoothstep(.2,1.,v);
          float pulso=.72+.28*sin(u*.9);
          vec3 arriba=vec3(1.), abajo=vec3(1.,.47,.38);
          vec3 col=mix(vec3(1.,.97,.84),mix(arriba,abajo,vC),vL);
          float a=espuma*.5*(1.-uPen*.75)+vL*(nucleo*pulso+halo*.4);
          gl_FragColor=vec4(col,clamp(a,0.,1.));
        }`,
    });
    const g = mergeGeometries(partes)!;
    partes.forEach((p) => p.dispose());
    const m = new THREE.Mesh(g, this.agua);
    m.renderOrder = 1;
    this.escena.add(m);
  }

  // ── Materias ─────────────────────────────────────────────────────────

  private crearGemas() {
    const lugar = new THREE.InstancedBufferAttribute(new Float32Array(MATERIAS.flatMap((m, i) => [m.x, m.y, RADIO[i]])), 3);
    const color = new THREE.InstancedBufferAttribute(new Float32Array(MATERIAS.flatMap((m) => {
      const n = parseInt(AREAS[m.area].color.slice(1), 16);
      return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    })), 3);
    const estado = new THREE.InstancedBufferAttribute(new Float32Array(N * 2).fill(1), 2); // brillo, elegida
    const marcas = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2); // arco, latido
    estado.setUsage(THREE.DynamicDrawUsage);
    const tiempo = { value: 0 };
    this.gemas = { estado, marcas, tiempo };

    const instanciar = (base: THREE.BufferGeometry) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute("position", base.getAttribute("position"));
      g.setAttribute("aLugar", lugar);
      g.setAttribute("aColor", color);
      g.setAttribute("aEstado", estado);
      g.setAttribute("aMarcas", marcas);
      g.instanceCount = N;
      return g;
    };
    const agregar = (g: THREE.BufferGeometry, m: THREE.Material, orden: number) => {
      const malla = new THREE.Mesh(g, m);
      malla.frustumCulled = false;
      malla.renderOrder = orden;
      this.escena.add(malla);
    };

    const disco = new THREE.PlaneGeometry(2, 2);
    disco.rotateX(-Math.PI / 2);
    agregar(instanciar(disco), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false,
      uniforms: { uT: tiempo },
      vertexShader: /* glsl */ `attribute vec3 aLugar; attribute vec2 aEstado,aMarcas; varying vec2 vP; varying vec4 vE; uniform float uT;
        void main(){ vP=position.xz; vE=vec4(aEstado,aMarcas); gl_Position=projectionMatrix*viewMatrix*vec4(aLugar.x+position.x*aLugar.z*2.15,.2,aLugar.y+position.z*aLugar.z*2.15,1.); }`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying vec4 vE; uniform float uT;
        void main(){
          float d=length(vP), aa=fwidth(d)*1.3;
          vec4 c=vec4(.0,.04,.09,smoothstep(1.,.18,length(vP-vec2(.07,.06)))*.62);
          float an=fract(atan(vP.x,-vP.y)/6.28318+1.);
          c=mix(c,vec4(1.),smoothstep(.60-aa,.60,d)*(1.-smoothstep(.69,.69+aa,d))*step(an,vE.z)*step(.001,vE.z));
          float f=fract(uT*.42); c=mix(c,vec4(1.),(1.-smoothstep(0.,.05+aa,abs(d-(.5+f*.48))))*(1.-f)*vE.w);
          c=mix(c,vec4(1.),smoothstep(.78-aa,.78,d)*(1.-smoothstep(.85,.85+aa,d))*vE.y);
          gl_FragColor=vec4(c.rgb,c.a*(.35+vE.x*.65));
        }`,
    }), 3);

    agregar(instanciar(new THREE.SphereGeometry(1, 28, 18)), new THREE.ShaderMaterial({
      transparent: true,
      vertexShader: /* glsl */ `attribute vec3 aLugar,aColor; attribute vec2 aEstado; varying vec3 vN,vV,vC; varying float vB;
        void main(){
          float r=aLugar.z*(.8+aEstado.x*.2)*(1.+aEstado.y*.18);
          vec3 p=vec3(aLugar.x,aLugar.z*.42,aLugar.y)+position*vec3(r,r*.78,r);
          vN=vec3(position.x,position.y/.78,position.z); vV=cameraPosition-p; vC=aColor; vB=aEstado.x;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      // Una perla con una sola ventana de luz: alcanza con la cuenta, sin luces ni reflejos de verdad.
      fragmentShader: /* glsl */ `varying vec3 vN,vV,vC; varying float vB;
        void main(){
          vec3 n=normalize(vN), v=normalize(vV), l=vec3(-.493,.789,-.345);
          float dif=max(0.,dot(n,l)*.62+.38), borde=pow(1.-max(0.,dot(n,v)),3.);
          float ventana=smoothstep(.90,.985,dot(reflect(-v,n),l));
          vec3 c=vC*(.26+.80*dif)+vec3(.10,.20,.30)*borde*.6;
          gl_FragColor=vec4(mix(c,vec3(1.),ventana*.62),.3+vB*.7);
        }`,
    }), 4);
  }

  // ── Lo que pide la interfaz ──────────────────────────────────────────

  registrar(codigo: number, el: HTMLElement | null) {
    if (el) this.etiquetas.set(codigo, el);
    else this.etiquetas.delete(codigo);
    this.despertar();
  }

  setVista(v: Vista) {
    if (v === this.vista) return;
    this.vista = v;
    this.libre = false;
    this.apuntar();
    if (v === "mapa") this.afinar();
  }

  setMargen(derecha: number, abajo: number, arriba: number) {
    const m = this.margen;
    if (m.derecha === derecha && m.abajo === abajo && m.arriba === arriba) return;
    this.margen = { derecha, abajo, arriba };
    this.libre = false;
    this.apuntar();
  }

  setFoco(f: Foco) {
    this.foco = f;
    const vivos = new Set([...f.citadas, ...f.arriba, ...f.abajo]);
    if (f.sel) vivos.add(f.sel);
    this.cauces.forEach((c, i) => {
      let l = 0, tono = this.tono[i];
      if (f.sel) {
        const up = (n: number) => n === f.sel || f.arriba.has(n);
        const down = (n: number) => n === f.sel || f.abajo.has(n);
        if (up(c.de) && up(c.a) && (!c.soloRendir || c.a === f.sel)) (l = c.a === f.sel ? 1 : 0.55), (tono = 0);
        else if (down(c.de) && down(c.a) && !c.soloRendir) (l = c.de === f.sel ? 1 : 0.5), (tono = 1);
      } else if (f.citadas.size > 1 && f.citadas.has(c.de) && f.citadas.has(c.a)) (l = 1), (tono = 0);
      this.luzMeta[i] = l;
      this.tono[i] = tono;
    });
    this.penumbraMeta = vivos.size ? 1 : 0;
    this.vivos = vivos;
    this.despertar();
    this.libre = false;
    this.apuntar();
  }

  setAvance(a: Avance, disponibles: Set<number>) {
    this.conMarcas = disponibles.size > 0;
    MATERIAS.forEach((m, i) => this.gemas.marcas.setXY(i, a[m.codigo] === "aprobada" ? 1 : a[m.codigo] === "regular" ? 0.5 : 0, disponibles.has(m.codigo) ? 1 : 0));
    this.gemas.marcas.needsUpdate = true;
    this.despertar();
  }

  acercar(factor: number) {
    this.libre = true;
    this.meta.d = THREE.MathUtils.clamp(this.meta.d * factor, 34, this.distanciaMaxima());
    this.despertar();
  }

  /** Lleva el mapa a un año de la carrera: en el celular no entran los cinco. */
  irA(anio: number) {
    const c = COLUMNAS[anio - 1];
    const e = this.encuadre(anio === 5 ? c - 14 : c - 17, anio === 5 ? c + 26 : c + 17, -36, 34);
    this.libre = true;
    Object.assign(this.meta, { x: e.x, z: e.z, d: THREE.MathUtils.clamp(e.d, 74, this.distanciaLegible()) });
    this.despertar();
  }

  private distanciaMaxima() {
    return Math.max(this.encuadre(-68, 84, -31, 34).d * 1.15, 120);
  }

  /** La piedra en alta se baja recién al entrar al mapa, y solo si el equipo viene bien. */
  private async afinar() {
    if (this.fina || this.fijo || this.nivel > 1 || Math.min(screen.width, screen.height) < 700) return;
    this.fina = true;
    try {
      const t = await cargarPiedra(4096);
      if (this.muerto) return t.dispose();
      const vieja = this.tierra.uniforms.uB.value as THREE.Texture;
      this.renderer.initTexture(t);
      this.tierra.uniforms.uB.value = t;
      vieja.dispose();
      this.despertar();
    } catch {}
  }

  private distanciaLegible() {
    return this.h / (LEGIBLE * 2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180));
  }

  private encuadre(x0: number, x1: number, z0: number, z1: number) {
    const libreW = Math.max(200, this.w - this.margen.derecha), libreH = Math.max(160, this.h - this.margen.abajo - this.margen.arriba);
    const alto = 2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180);
    const pxPorU = Math.min(libreW / (x1 - x0), libreH / ((z1 - z0) * 0.93));
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, d: this.h / pxPorU / alto };
  }

  private apuntar(yaMismo = false) {
    this.despertar();
    const m = this.meta;
    m.corrX = this.margen.derecha / 2;
    m.corrY = (this.margen.abajo - this.margen.arriba) / 2;
    if (this.vista === "inicio") {
      const angosto = this.w < 760;
      Object.assign(m, angosto ? { x: 8, z: 2, d: 118, pitch: 0.74, yaw: -0.62 } : { x: 6, z: 1, d: 92, pitch: 0.98, yaw: -0.5 });
      if (!angosto) m.corrX = -this.w * 0.1;
      m.corrY = angosto ? this.h * 0.2 : 0;
      return;
    }
    if (this.libre && !yaMismo) return;
    m.pitch = 0.36;
    m.yaw = 0;
    const angosto = this.w - this.margen.derecha < 720;
    const f = this.foco;
    const cerca = [...(f.sel ? [f.sel, ...porCodigo.get(f.sel)!.cursar, ...[...f.abajo].filter((c) => porCodigo.get(c)!.cursar.includes(f.sel!))] : f.citadas)].map((c) => porCodigo.get(c)!);
    let caja: [number, number, number, number];
    if (cerca.length) {
      const xs = cerca.map((c) => c.x), ys = cerca.map((c) => c.y);
      caja = [Math.min(...xs) - 11, Math.max(...xs) + 11, Math.min(...ys) - 7, Math.max(...ys) + 9];
    } else if (angosto) {
      caja = [-68, -8, -36, 34];
    } else caja = [-68, 82, -36, 34];
    const e = this.encuadre(...caja);
    m.x = e.x;
    m.z = e.z;
    m.d = Math.max(e.d, 74);
    // Si no entra todo con nombres legibles, se muestra una parte y se recorre arrastrando.
    const legible = this.distanciaLegible();
    if (!cerca.length && this.w >= 760 && m.d > legible) {
      m.d = legible;
      m.x = -70 + (this.w - this.margen.derecha) / 2 / LEGIBLE;
      m.z = Math.min(1, -38 + (this.h - this.margen.abajo - this.margen.arriba) / 2 / LEGIBLE);
    }
  }

  private asentar() {
    Object.assign(this.rig, this.meta);
    this.penumbra = this.penumbraMeta;
    this.luzMeta.forEach((l, i) => (this.luz[i] = l));
    MATERIAS.forEach((m, i) => (this.brillo[i] = this.estaVivo(m.codigo) ? 1 : 0));
  }

  private estaVivo(codigo: number) {
    return !this.vivos.size || this.vivos.has(codigo);
  }

  /** Avisa que algo cambió: se anima a pleno por un rato y después se afloja. */
  private despertar() {
    this.pendiente = true;
    this.despierto = performance.now() + 1800;
  }

  // ── Gestos ───────────────────────────────────────────────────────────

  private escuchar() {
    const el = this.lienzo;
    const oir = (n: string, f: (e: never) => void, o?: AddEventListenerOptions, t: EventTarget = el) => {
      t.addEventListener(n, f as EventListener, o);
      this.limpiar.push(() => t.removeEventListener(n, f as EventListener, o));
    };
    const dedos = new Map<number, { x: number; y: number }>();
    let vx = 0, vz = 0, cuando = 0;
    const escala = () => (2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180) * this.meta.d) / this.h;
    const correr = (x: number, z: number) => {
      this.meta.x = THREE.MathUtils.clamp(this.meta.x + x, -70, 85);
      this.meta.z = THREE.MathUtils.clamp(this.meta.z + z, -36, 38);
    };
    oir("pointerdown", (e: PointerEvent) => {
      if (this.vista !== "mapa") return;
      dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.arrastrando = true;
      vx = vz = 0;
      el.setPointerCapture(e.pointerId);
    });
    oir("pointermove", (e: PointerEvent) => {
      const p = dedos.get(e.pointerId);
      if (!p) return;
      const otros = [...dedos.entries()].filter(([id]) => id !== e.pointerId).map(([, q]) => q);
      if (otros.length) {
        const a = Math.hypot(p.x - otros[0].x, p.y - otros[0].y), b = Math.hypot(e.clientX - otros[0].x, e.clientY - otros[0].y);
        if (a > 4 && b > 4) this.acercar(a / b);
      }
      const k = escala() / (otros.length ? 2 : 1);
      this.libre = true;
      const mx = -(e.clientX - p.x) * k, mz = (-(e.clientY - p.y) * k) / Math.cos(this.meta.pitch);
      vx = suave(vx, mx, 0.4);
      vz = suave(vz, mz, 0.4);
      cuando = e.timeStamp;
      correr(mx, mz);
      this.rig.x = suave(this.rig.x, this.meta.x, 0.6);
      this.rig.z = suave(this.rig.z, this.meta.z, 0.6);
      this.despertar();
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const soltar = (e: PointerEvent) => {
      dedos.delete(e.pointerId);
      this.arrastrando = dedos.size > 0;
      // Si se soltó con envión, el mapa sigue un poco.
      if (!dedos.size && !this.fijo && e.timeStamp - cuando < 60) correr(vx * 7, vz * 7);
      vx = vz = 0;
      this.despertar();
    };
    oir("pointerup", soltar);
    oir("pointercancel", soltar);
    oir("wheel", (e: WheelEvent) => {
      if (this.vista !== "mapa") return;
      e.preventDefault();
      const antes = escala(), f = Math.exp(THREE.MathUtils.clamp(e.deltaY, -120, 120) * 0.0016);
      this.acercar(f);
      const dif = antes - escala();
      this.meta.x += (e.clientX - (this.w - this.margen.derecha) / 2) * dif;
      this.meta.z += (e.clientY - this.h / 2) * dif;
    }, { passive: false });
    const obs = new ResizeObserver(() => {
      this.medir();
      this.apuntar();
    });
    obs.observe(el);
    this.limpiar.push(() => obs.disconnect());
  }

  private medir() {
    this.w = this.lienzo.clientWidth || innerWidth;
    this.h = this.lienzo.clientHeight || innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, NIVELES[this.nivel]));
    this.renderer.setSize(this.w, this.h, false);
    this.camara.aspect = this.w / this.h;
    this.despertar();
  }

  // ── Cuadro a cuadro ──────────────────────────────────────────────────

  private ciclo = (ahora: number) => {
    this.cuadro = requestAnimationFrame(this.ciclo);
    const crudo = ahora - this.antes;
    this.antes = ahora;
    if (document.hidden || crudo > 1000) return;

    if (this.fijo || this.menosMovimiento.matches) {
      if (!this.pendiente) return;
      if (this.fijo) {
        // Mientras se arrastra, liviano; al soltar, un cuadro nítido.
        const escala = Math.min(devicePixelRatio, this.arrastrando ? 0.5 : 1);
        if (this.renderer.getPixelRatio() !== escala) this.renderer.setPixelRatio(escala);
      }
      this.asentar();
      this.dibujar();
      return;
    }
    this.vigilar(crudo);
    // En reposo alcanza con 30 cuadros por segundo para que corra el agua.
    if (ahora > this.despierto && ahora - this.ultimo < 30) return;
    const dt = Math.min(ahora - this.ultimo, 60) / 1000;
    this.ultimo = ahora;
    this.avanzar(dt);
    this.dibujar();
  };

  /** Si el equipo no llega, baja la resolución de a un escalón; al final, deja de animar. */
  private vigilar(crudo: number) {
    this.ritmo = suave(this.ritmo, Math.min(crudo, 60), 0.06);
    // 40 ms y no menos: el ahorro de batería de los celulares ya fija 33.
    if (++this.muestras < 24 || this.ritmo < 40) return;
    this.muestras = 0;
    this.ritmo = 16;
    if (this.nivel < NIVELES.length - 1) this.nivel++;
    else this.fijo = true;
    try {
      sessionStorage.setItem(NIVEL_GUARDADO, String(this.fijo ? NIVELES.length : this.nivel));
    } catch {}
    this.medir();
  }

  private avanzar(dt: number) {
    this.t += dt;
    const k = 1 - Math.exp(-dt * (this.vista === "inicio" ? 1.9 : 3.4));
    for (const c of Object.keys(this.rig) as (keyof typeof this.rig)[]) this.rig[c] = suave(this.rig[c], this.meta[c], k);
    const q = 1 - Math.exp(-dt * 5);
    this.penumbra = suave(this.penumbra, this.penumbraMeta, q);
    for (let i = 0; i < this.luz.length; i++) this.luz[i] = suave(this.luz[i], this.luzMeta[i], q);
    MATERIAS.forEach((m, i) => (this.brillo[i] = suave(this.brillo[i], this.estaVivo(m.codigo) ? 1 : 0, q)));
  }

  private dibujar() {
    this.pendiente = false;
    const r = this.rig;
    const deriva = this.vista === "inicio" ? Math.sin(this.t * 0.09) * 9 : 0;
    const yaw = r.yaw + (deriva ? Math.sin(this.t * 0.06) * 0.05 : 0);
    const cx = r.x + deriva, s = Math.sin(r.pitch) * r.d;
    this.camara.position.set(cx + Math.sin(yaw) * s, Math.cos(r.pitch) * r.d, r.z + Math.cos(yaw) * s);
    this.camara.lookAt(cx, 0, r.z);
    this.camara.setViewOffset(this.w, this.h, r.corrX, r.corrY, this.w, this.h);
    this.camara.updateMatrixWorld();

    this.tierra.uniforms.uPen.value = this.penumbra * 0.82;
    this.agua.uniforms.uT.value = this.t;
    this.agua.uniforms.uPen.value = this.penumbra;
    this.gemas.tiempo.value = this.t;
    MATERIAS.forEach((m, i) => this.gemas.estado.setXY(i, this.brillo[i], this.foco.sel === m.codigo ? 1 : 0));
    this.gemas.estado.needsUpdate = true;
    this.renderer.render(this.escena, this.camara);
    this.ubicarEtiquetas();
  }

  private huella = "";
  private ubicarEtiquetas() {
    const r = this.rig;
    const mostrar = this.vista === "mapa" && r.pitch < 0.62;
    // Con la cámara quieta no hay nada que mover en el DOM.
    const huella = mostrar
      ? [r.x, r.z, r.d, r.corrX, r.corrY].map((n) => n.toFixed(2)).join() + r.pitch.toFixed(3) + [this.w, this.h, this.foco.sel, this.conMarcas, this.etiquetas.size, [...this.vivos]].join()
      : `oculto${this.etiquetas.size}`;
    if (huella === this.huella) return;
    this.huella = huella;

    const pxPorU = this.h / (2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180) * r.d);
    this.lienzo.parentElement?.classList.toggle("sin-etiquetas", !mostrar);
    if (!mostrar) return;
    this.lienzo.parentElement?.classList.toggle("apretado", pxPorU < 7.6);
    for (const [codigo, el] of this.etiquetas) {
      const m = porCodigo.get(codigo);
      // Los carteles de año se identifican del 1 al 5.
      if (m) this.v.set(m.x, 0.4, m.y).project(this.camara);
      else this.v.set(COLUMNAS[codigo - 1], 0, -33.5).project(this.camara);
      const vivo = m ? this.estaVivo(codigo) : !this.vivos.size;
      el.style.transform = `translate3d(${(((this.v.x + 1) / 2) * this.w).toFixed(1)}px,${(((1 - this.v.y) / 2) * this.h).toFixed(1)}px,0)`;
      el.style.opacity = this.w < 760 && pxPorU < 5.9 && !this.vivos.size ? "0" : vivo ? "1" : pxPorU > 11 ? "0.45" : "0";
      if (m) el.style.setProperty("--r", `${(RADIO[PUESTO.get(codigo)!] * pxPorU * (this.foco.sel === codigo ? 1.95 : this.conMarcas ? 1.45 : 1.1)).toFixed(1)}px`);
    }
  }

  destruir() {
    this.muerto = true;
    cancelAnimationFrame(this.cuadro);
    this.limpiar.forEach((f) => f());
    this.escena.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    (this.tierra.uniforms.uB.value as THREE.Texture | null)?.dispose();
    this.renderer.dispose();
  }
}
