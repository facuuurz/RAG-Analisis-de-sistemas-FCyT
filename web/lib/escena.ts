import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AREAS, MATERIAS, porCodigo, type Avance } from "./plan";

// El plan como un delta tallado en lapislázuli, con los ríos en oro. Cada
// correlatividad es un cauce que corre de una materia a la que habilita.

const X0 = -95, X1 = 115, Z0 = -82, Z1 = 82;
const ANCHO = X1 - X0, ALTO = Z1 - Z0;
const COSTA = 84;

type Cauce = { de: number; a: number; soloRendir: boolean; puntos: THREE.Vector2[]; ancho: number };
export type Foco = { sel: number | null; arriba: Set<number>; abajo: Set<number>; citadas: Set<number> };
export type Vista = "inicio" | "mapa";

const azar = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const suave = (a: number, b: number, k: number) => a + (b - a) * k;

function serpentear(ax: number, ay: number, bx: number, by: number, semilla: number, amp: number, n = 56) {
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

function trazarCauces(): Cauce[] {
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

const RUIDO = /* glsl */ `
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; mat2 r=mat2(.8,.6,-.6,.8); for(int i=0;i<6;i++){ s+=a*vn(p); p=r*p*2.03+7.1; a*=.5; } return s; }
`;

// Un estudio de joyería: cúpula oscura abajo, clara arriba, y una sola ventana de luz.
function estudio() {
  const e = new THREE.Scene();
  const cupula = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 vP; void main(){ float h=vP.y*.5+.5;
        vec3 c=mix(vec3(.02,.07,.12),vec3(.62,.67,.72),smoothstep(.35,1.,h));
        float v=smoothstep(.90,.95,dot(vP,normalize(vec3(-.5,.8,-.35))));
        gl_FragColor=vec4(c+v*5.,1.); }`,
    }),
  );
  e.add(cupula);
  return e;
}

export class Delta {
  private renderer: THREE.WebGLRenderer;
  private escena = new THREE.Scene();
  private camara = new THREE.PerspectiveCamera(32, 1, 1, 900);
  private cauces = trazarCauces();
  private tierra!: THREE.ShaderMaterial;
  private agua!: THREE.ShaderMaterial;
  private gemas = new Map<number, { malla: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; aro: THREE.ShaderMaterial; brillo: number; r: number }>();
  private etiquetas = new Map<number, HTMLElement>();
  private luz: number[];
  private luzMeta: number[];
  private tono: number[];
  private rig = { x: -8, z: 4, d: 260, pitch: 0.2, yaw: -0.5, corrX: 0, corrY: 0 };
  private meta = { ...this.rig };
  private nubes = 1;
  private penumbra = 0;
  private vista: Vista = "inicio";
  private margen = { derecha: 0, abajo: 0, arriba: 0 };
  private foco: Foco = { sel: null, arriba: new Set(), abajo: new Set(), citadas: new Set() };
  private w = 1;
  private h = 1;
  private cuadro = 0;
  private antes = 0;
  private t = 0;
  private lentos = 0;
  private quieto = matchMedia("(prefers-reduced-motion: reduce)");
  private libre = false; // la persona movió el mapa a mano
  private horneado!: THREE.WebGLRenderTarget;
  private limpiar: (() => void)[] = [];
  private v = new THREE.Vector3();

  constructor(private lienzo: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x001a2f, 1);
    this.luz = this.cauces.map(() => 0);
    this.luzMeta = this.cauces.map(() => 0);
    this.tono = this.cauces.map(() => 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.escena.environment = pmrem.fromScene(estudio(), 0.02).texture;
    pmrem.dispose();
    const sol = new THREE.DirectionalLight(0xfff4e2, 1.7);
    sol.position.set(-60, 90, -40);
    this.escena.add(sol);

    this.hornear();
    this.crearAgua();
    this.crearGemas();
    this.escuchar();
    this.medir();
    this.apuntar(true);
    if (this.quieto.matches) this.asentar();
    else this.rig = { ...this.meta, d: this.meta.d * 2.6, pitch: 0.12, yaw: this.meta.yaw - 0.5 };
    this.ciclo = this.ciclo.bind(this);
    this.cuadro = requestAnimationFrame(this.ciclo);
  }

  // ── Terreno ──────────────────────────────────────────────────────────

  private mascara(tam: number) {
    const c = document.createElement("canvas");
    c.width = tam;
    c.height = Math.round((tam * ALTO) / ANCHO);
    const g = c.getContext("2d")!;
    const k = tam / ANCHO;
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = "lighten";
    g.lineCap = g.lineJoin = "round";
    const ALCANCE = 3.6;
    // Cada trazo se repite de ancho a fino: el gris queda como la distancia a la orilla.
    const trazar = (pts: THREE.Vector2[], ancho: number, pasos = 14, ancho2 = ancho) => {
      for (let i = 0; i <= pasos; i++) {
        const v = i / pasos;
        const fuera = (0.5 - v) * 2 * ALCANCE;
        const gris = Math.round(v * 255);
        g.strokeStyle = `rgb(${gris},${gris},${gris})`;
        if (ancho === ancho2) {
          const w = v <= 0.5 ? ancho + fuera * 2 : ancho * (1 - (v - 0.5) * 2);
          if (w <= 0.02) continue;
          g.lineWidth = w * k;
          g.beginPath();
          pts.forEach((p, j) => (j ? g.lineTo((p.x - X0) * k, (p.y - Z0) * k) : g.moveTo((p.x - X0) * k, (p.y - Z0) * k)));
          g.stroke();
        } else {
          for (let j = 1; j < pts.length; j++) {
            const a = suave(ancho, ancho2, j / pts.length);
            const w = v <= 0.5 ? a + fuera * 2 : a * (1 - (v - 0.5) * 2);
            if (w <= 0.02) continue;
            g.lineWidth = w * k;
            g.beginPath();
            g.moveTo((pts[j - 1].x - X0) * k, (pts[j - 1].y - Z0) * k);
            g.lineTo((pts[j].x - X0) * k, (pts[j].y - Z0) * k);
            g.stroke();
          }
        }
      }
    };
    for (const e of this.cauces) trazar(e.puntos, e.ancho);
    // Nacientes: de primer año hacia el borde izquierdo.
    for (const m of MATERIAS.filter((x) => x.anio === 1)) {
      trazar(serpentear(X0 - 4, m.y * 1.25 + (azar(m.codigo) - 0.5) * 9, m.x, m.y, m.codigo * 3, 1.6), 0.15, 12, 0.75);
      trazar(serpentear(X0 - 4, m.y * 1.1 - 6 + azar(m.codigo + 1) * 14, m.x - 14, m.y + 1.5, m.codigo * 5, 1.4), 0.1, 10, 0.4);
    }
    // Desembocadura.
    const t = porCodigo.get(533)!;
    for (let i = 0; i < 9; i++) {
      const y = (i - 4) * 9.5 + (azar(i + 70) - 0.5) * 5;
      trazar(serpentear(t.x, t.y, COSTA + 4, y, i * 31 + 5, 1.1), i === 4 ? 2.2 : 0.8, 14, i === 4 ? 6 : 2.4);
    }
    // Riachos ciegos: lo que hace que un delta parezca un delta.
    for (let i = 0; i < 120; i++) {
      const e = this.cauces[Math.floor(azar(i + 500) * this.cauces.length)];
      const p = e.puntos[6 + Math.floor(azar(i + 900) * 44)];
      const pts = [p.clone()];
      let ang = azar(i + 1300) * 6.28;
      const largo = 6 + azar(i + 1700) * 16;
      for (let j = 0; j < largo; j++) {
        ang += (azar(i * 53 + j) - 0.5) * 0.8;
        const u = pts[pts.length - 1];
        pts.push(new THREE.Vector2(u.x + Math.cos(ang) * 0.55, u.y + Math.sin(ang) * 0.55));
      }
      trazar(pts, 0.24, 14, 0.05);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  private hornear() {
    const chico = Math.min(innerWidth, innerHeight) < 600;
    const tam = Math.min(this.renderer.capabilities.maxTextureSize, chico ? 3072 : 4096);
    const mascara = this.mascara(tam);
    const alto = Math.round((tam * ALTO) / ANCHO);
    this.horneado = new THREE.WebGLRenderTarget(tam, alto, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
    this.horneado.texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const mat = new THREE.ShaderMaterial({
      uniforms: { uM: { value: mascara }, uT: { value: new THREE.Vector2(ANCHO, ALTO) }, uPx: { value: new THREE.Vector2(1 / tam, 1 / alto) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec2 vUv; uniform sampler2D uM; uniform vec2 uT,uPx; ${RUIDO}
        // Distancia al núcleo más cercano: de ahí salen los anillos de la piedra.
        float nucleos(vec2 p){ vec2 i=floor(p),f=fract(p); float r=0.;
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=vec2(h21(i+g),h21(i+g+17.3)); float d=length(g+o-f); r+=exp(-7.*d); }
          return -log(r)/7.; }
        float campo(vec2 w){ vec2 q=vec2(fbm(w*.05),fbm(w*.05+31.7))-.5; return nucleos(w*.052+q*1.5)+(fbm(w*.13+q*2.)-.5)*.22; }
        float orilla(vec2 uv){ return texture2D(uM,uv).r; }
        void main(){
          vec2 w=vUv*uT;
          vec2 tiembla=(vec2(fbm(w*.6),fbm(w*.6+40.))-.5)*.3;
          vec2 uv=(w+tiembla)/uT;
          float m=orilla(uv);
          vec2 e=vec2(.07,0.)/uT.x, ey=vec2(0.,.07)/uT.y;
          vec2 g=vec2(orilla(uv+e.xy)-orilla(uv-e.xy),orilla(uv+ey)-orilla(uv-ey));
          float costa=${(COSTA - X0).toFixed(1)}+(fbm(vec2(w.y*.035,3.))-.5)*20.+(fbm(vec2(w.y*.3,8.))-.5)*4.;
          float mar=smoothstep(-3.6,3.6,w.x-costa);
          float agua=max(m,mar);
          // Piedra azul: anillos finos y anchos que se aprietan contra la orilla
          float t=campo(w)*1.15-smoothstep(.02,.5,agua)*.1;
          float ancha=.5+.5*sin(t*30.+fbm(w*.09)*5.), media=.5+.5*sin(t*83.+1.3), fina=.5+.5*sin(t*230.);
          float v=ancha*.52+media*.33+fina*.15;
          vec3 c=mix(vec3(.0,.075,.15),vec3(.0,.17,.31),smoothstep(.12,.42,v));
          c=mix(c,vec3(.0,.31,.52),smoothstep(.42,.68,v));
          c=mix(c,vec3(.10,.55,.83),smoothstep(.72,.98,v)*.72);
          float veta=fbm(w*vec2(.5,.9)+t*4.);
          c*=.72+veta*.56; c*=.94+.12*vn(w*8.);
          c=mix(c,vec3(.0,.06,.13),smoothstep(.62,.9,fbm(w*.034+3.))*.5);
          // Pirita: el polvo dorado que trae el lapislázuli
          float p1=smoothstep(.80,.9,vn(w*6.5))*smoothstep(.5,.68,fbm(w*.16+11.));
          c=mix(c,vec3(.95,.74,.36),p1*.75);
          // Sombra del engaste
          float dentro=smoothstep(.488,.508,agua);
          c*=1.-smoothstep(.34,.49,agua)*.6*(1.-dentro);
          // Oro pulido: el borde toma luz según hacia dónde mira
          vec2 dir=normalize(g+1e-5); float bisel=(1.-smoothstep(.5,.74,m))*step(.001,length(g));
          float luz=dot(dir,normalize(vec2(-.55,-.83)));
          float pulido=vn(w*.42+fbm(w*.3)*1.5);
          vec3 oro=mix(vec3(.80,.53,.19),vec3(.98,.77,.38),smoothstep(.2,.8,pulido))*(.95+.1*vn(w*7.));
          oro+=(-luz)*bisel*vec3(.42,.38,.3);
          oro=mix(oro,vec3(1.,.93,.72),smoothstep(.72,.95,pulido)*.5);
          // El mar recibe el oro en plumas y se va a lo hondo
          float lejos=smoothstep(-2.,15.,w.x-costa);
          float pluma=fbm(vec2(w.x*.05-fbm(w*.09)*1.8,w.y*.11+fbm(w*.06+4.)*2.2));
          vec3 oceano=mix(vec3(.90,.68,.32),vec3(.0,.10,.22),smoothstep(.18,.62,lejos*.95+(pluma-.5)*.9));
          c=mix(c,mix(oro,oceano,mar),dentro);
          gl_FragColor=vec4(clamp(c,0.,1.),dentro);
        }`,
      depthTest: false,
    });
    const cuadro = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const e = new THREE.Scene();
    e.add(cuadro);
    this.renderer.setRenderTarget(this.horneado);
    this.renderer.render(e, new THREE.Camera());
    this.renderer.setRenderTarget(null);
    mascara.dispose();
    mat.dispose();
    cuadro.geometry.dispose();

    this.tierra = new THREE.ShaderMaterial({
      uniforms: { uB: { value: this.horneado.texture }, uT: { value: 0 }, uNube: { value: 1 }, uPen: { value: 0 }, uD: { value: 200 } },
      vertexShader: /* glsl */ `varying vec2 vW; varying float vZ;
        void main(){ vec4 p=modelMatrix*vec4(position,1.); vW=p.xz; vec4 m=viewMatrix*p; vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec2 vW; varying float vZ; uniform sampler2D uB; uniform float uT,uNube,uPen,uD; ${RUIDO}
        void main(){
          vec2 uv=(vW-vec2(${X0}.,${Z0}.))/vec2(${ANCHO}.,${ALTO}.);
          vec4 b=texture2D(uB,clamp(uv,.001,.999)); vec3 c=b.rgb;
          float cerca=1.-smoothstep(60.,170.,uD);
          c*=1.+(vn(vW*14.)-.5)*.22*cerca*(1.-b.a);
          float ola=vn(vW*vec2(1.6,2.6)-vec2(uT*.9,0.))*vn(vW*vec2(2.7,1.9)-vec2(uT*1.4,uT*.2));
          c+=b.a*vec3(1.,.9,.66)*smoothstep(.2,.75,ola)*.3;
          // Fuera del foco, el terreno se apaga
          float l=dot(c,vec3(.3,.5,.2));
          c=mix(c,mix(vec3(l),c,.7)*vec3(.40,.44,.48),uPen);
          // Bordes de la escena
          vec2 q=abs(uv-.5)*2.; float fin=max(smoothstep(.86,1.,q.x),smoothstep(.84,1.,q.y));
          c=mix(c,vec3(.0,.10,.185),fin);
          if(uNube>.004){
            vec2 p=vW*.022+vec2(uT*.012,0.);
            float s=fbm(p+fbm(p*2.+5.)*.7), so=fbm(p+vec2(.09,.07)+fbm(p*2.+5.)*.7);
            float corte=mix(.64,.34,uNube);
            c*=1.-smoothstep(corte,corte+.24,so)*.42*min(1.,uNube*2.);
            c=mix(c,vec3(.97,.985,1.),smoothstep(corte+.04,corte+.34,s)*min(1.,uNube*1.9)*.93);
          }
          gl_FragColor=vec4(c,1.);
        }`,
    });
    const plano = new THREE.PlaneGeometry(ANCHO * 1.9, ALTO * 2.6);
    plano.rotateX(-Math.PI / 2);
    const malla = new THREE.Mesh(plano, this.tierra);
    malla.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    this.escena.add(malla);
  }

  // ── Corriente ────────────────────────────────────────────────────────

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
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vU; varying float vL,vC,vS; uniform float uT,uPen; ${RUIDO}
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
    const esfera = new THREE.SphereGeometry(1, 40, 28);
    const disco = new THREE.PlaneGeometry(2, 2);
    disco.rotateX(-Math.PI / 2);
    for (const m of MATERIAS) {
      const r = (m.codigo === 533 ? 1.35 : 0.78) + (m.horas / 160) * 0.62;
      const color = new THREE.Color(AREAS[m.area].color);
      const mat = new THREE.MeshPhysicalMaterial({
        color, roughness: 0.34, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
        envMapIntensity: 0.9, emissive: color, emissiveIntensity: 0.05, transparent: true,
      });
      const malla = new THREE.Mesh(esfera, mat);
      malla.position.set(m.x, r * 0.42, m.y);
      malla.scale.set(r, r * 0.78, r);
      malla.renderOrder = 4;
      const aro = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uArco: { value: 0 }, uLatido: { value: 0 }, uSel: { value: 0 }, uOp: { value: 1 }, uT: { value: 0 } },
        vertexShader: `varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: /* glsl */ `precision highp float; varying vec2 vP; uniform float uArco,uLatido,uSel,uOp,uT;
          void main(){
            float d=length(vP), aa=fwidth(d)*1.3;
            float sombra=smoothstep(1.,.18,length(vP-vec2(.07,.06)))*.62;
            vec4 c=vec4(.0,.04,.09,sombra);
            float an=fract(atan(vP.x,-vP.y)/6.28318+1.);
            float anillo=smoothstep(.60-aa,.60,d)*(1.-smoothstep(.69,.69+aa,d))*step(an,uArco)*step(.001,uArco);
            c=mix(c,vec4(1.),anillo);
            float f=fract(uT*.42); float onda=(1.-smoothstep(0.,.05+aa,abs(d-(.5+f*.48))))*(1.-f)*uLatido;
            c=mix(c,vec4(1.,1.,1.,1.),onda);
            float s=smoothstep(.78-aa,.78,d)*(1.-smoothstep(.85,.85+aa,d))*uSel;
            c=mix(c,vec4(1.),s);
            gl_FragColor=vec4(c.rgb,c.a*uOp);
          }`,
      });
      const base = new THREE.Mesh(disco, aro);
      base.position.set(m.x, 0.2, m.y);
      base.scale.setScalar(r * 2.15);
      base.renderOrder = 3;
      this.escena.add(base, malla);
      this.gemas.set(m.codigo, { malla, mat, aro, brillo: 1, r });
    }
  }

  // ── Lo que pide la interfaz ──────────────────────────────────────────

  registrar(codigo: number, el: HTMLElement | null) {
    if (el) this.etiquetas.set(codigo, el);
    else this.etiquetas.delete(codigo);
  }

  setVista(v: Vista) {
    if (v === this.vista) return;
    this.vista = v;
    this.libre = false;
    this.apuntar();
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
    this.libre = false;
    this.apuntar();
  }
  private penumbraMeta = 0;
  private vivos = new Set<number>();

  private conMarcas = false;
  setAvance(a: Avance, disponibles: Set<number>) {
    this.conMarcas = disponibles.size > 0;
    for (const [codigo, g] of this.gemas) {
      g.aro.uniforms.uArco.value = a[codigo] === "aprobada" ? 1 : a[codigo] === "regular" ? 0.5 : 0;
      g.aro.uniforms.uLatido.value = disponibles.has(codigo) ? 1 : 0;
    }
  }

  acercar(factor: number) {
    this.libre = true;
    this.meta.d = THREE.MathUtils.clamp(this.meta.d * factor, 34, this.distanciaMaxima());
  }

  private distanciaMaxima() {
    return Math.max(this.encuadre(-68, 84, -31, 34).d * 1.15, 120);
  }

  private encuadre(x0: number, x1: number, z0: number, z1: number) {
    const libreW = Math.max(200, this.w - this.margen.derecha), libreH = Math.max(160, this.h - this.margen.abajo - this.margen.arriba);
    const alto = 2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180);
    const pxPorU = Math.min(libreW / (x1 - x0), libreH / ((z1 - z0) * 0.93));
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, d: this.h / pxPorU / alto };
  }

  private apuntar(yaMismo = false) {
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
      caja = [-68, -8, -30, 34];
    } else caja = [-68, 82, -32, 34];
    const e = this.encuadre(...caja);
    m.x = e.x;
    m.z = e.z;
    m.d = Math.max(e.d, 74);
  }

  private asentar() {
    this.rig = { ...this.meta };
    this.nubes = this.vista === "inicio" ? 0.36 : 0;
    this.penumbra = this.penumbraMeta;
    this.luz.forEach((_, i) => (this.luz[i] = this.luzMeta[i]));
  }

  // ── Gestos ───────────────────────────────────────────────────────────

  private escuchar() {
    const el = this.lienzo;
    const oir = (n: string, f: (e: never) => void, o?: AddEventListenerOptions, t: EventTarget = el) => {
      t.addEventListener(n, f as EventListener, o);
      this.limpiar.push(() => t.removeEventListener(n, f as EventListener, o));
    };
    const dedos = new Map<number, { x: number; y: number }>();
    const escala = () => (2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180) * this.meta.d) / this.h;
    oir("pointerdown", (e: PointerEvent) => {
      if (this.vista !== "mapa") return;
      dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
      this.meta.x = THREE.MathUtils.clamp(this.meta.x - (e.clientX - p.x) * k, -70, 85);
      this.meta.z = THREE.MathUtils.clamp(this.meta.z - ((e.clientY - p.y) * k) / Math.cos(this.meta.pitch), -36, 38);
      this.rig.x = suave(this.rig.x, this.meta.x, 0.6);
      this.rig.z = suave(this.rig.z, this.meta.z, 0.6);
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const soltar = (e: PointerEvent) => dedos.delete(e.pointerId);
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
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.lentos > 3 ? 1 : 2));
    this.renderer.setSize(this.w, this.h, false);
    this.camara.aspect = this.w / this.h;
  }

  // ── Cuadro a cuadro ──────────────────────────────────────────────────

  private ciclo(ahora: number) {
    this.cuadro = requestAnimationFrame(this.ciclo);
    if (document.hidden) return;
    const crudo = this.antes ? ahora - this.antes : 16;
    this.antes = ahora;
    const dt = Math.min(crudo, 60) / 1000;
    // Si el equipo no llega, se baja la resolución una sola vez.
    if (this.t > 3 && this.lentos <= 3) {
      this.lentos = crudo > 34 ? this.lentos + 0.05 : Math.max(0, this.lentos - 0.02);
      if (this.lentos > 3) this.medir();
    }
    this.avanzar(dt);
  }

  avanzar(dt: number) {
    const quieto = this.quieto.matches;
    if (quieto) this.asentar();
    else {
      this.t += dt;
      const k = 1 - Math.exp(-dt * (this.vista === "inicio" ? 1.5 : 3.1));
      for (const c of Object.keys(this.rig) as (keyof typeof this.rig)[]) this.rig[c] = suave(this.rig[c], this.meta[c], k);
      this.nubes = suave(this.nubes, this.vista === "inicio" ? 0.36 : 0, 1 - Math.exp(-dt * 1.4));
      const q = 1 - Math.exp(-dt * 5);
      this.penumbra = suave(this.penumbra, this.penumbraMeta, q);
      this.luz.forEach((l, i) => (this.luz[i] = suave(l, this.luzMeta[i], q)));
    }
    const r = this.rig;
    const deriva = this.vista === "inicio" && !quieto ? Math.sin(this.t * 0.09) * 9 : 0;
    const yaw = r.yaw + (deriva ? Math.sin(this.t * 0.06) * 0.05 : 0);
    const cx = r.x + deriva, s = Math.sin(r.pitch) * r.d;
    this.camara.position.set(cx + Math.sin(yaw) * s, Math.cos(r.pitch) * r.d, r.z + Math.cos(yaw) * s);
    this.camara.lookAt(cx, 0, r.z);
    this.camara.setViewOffset(this.w, this.h, r.corrX, r.corrY, this.w, this.h);
    this.camara.updateMatrixWorld();

    const u = this.tierra.uniforms;
    u.uT.value = this.t;
    u.uNube.value = this.nubes;
    u.uPen.value = this.penumbra * 0.82;
    u.uD.value = r.d;
    this.agua.uniforms.uT.value = this.t;
    this.agua.uniforms.uPen.value = this.penumbra;

    for (const [codigo, g] of this.gemas) {
      const vivo = !this.vivos.size || this.vivos.has(codigo);
      g.brillo = quieto ? (vivo ? 1 : 0) : suave(g.brillo, vivo ? 1 : 0, 1 - Math.exp(-dt * 6));
      const sel = this.foco.sel === codigo;
      g.mat.opacity = 0.3 + g.brillo * 0.7;
      const esc = g.r * (0.8 + g.brillo * 0.2) * (sel ? 1.18 : 1);
      g.malla.scale.set(esc, esc * 0.78, esc);
      g.aro.uniforms.uT.value = this.t + codigo * 0.13;
      g.aro.uniforms.uOp.value = 0.35 + g.brillo * 0.65;
      g.aro.uniforms.uSel.value = sel ? 1 : 0;
    }
    this.renderer.render(this.escena, this.camara);
    this.ubicarEtiquetas();
  }

  private ubicarEtiquetas() {
    const pxPorU = this.h / (2 * Math.tan(((this.camara.fov / 2) * Math.PI) / 180) * this.rig.d);
    const mostrar = this.vista === "mapa" && this.rig.pitch < 0.62;
    if (this.etiquetas.size) this.lienzo.parentElement?.classList.toggle("apretado", pxPorU < 7.6);
    for (const [codigo, el] of this.etiquetas) {
      if (codigo < 10) {
        // Los carteles de año se identifican del 1 al 5.
        this.v.set([-52, -27, -1, 25, 48][codigo - 1], 0, -33.5).project(this.camara);
      } else {
        const m = porCodigo.get(codigo)!;
        this.v.set(m.x, 0.4, m.y).project(this.camara);
      }
      const x = ((this.v.x + 1) / 2) * this.w, y = ((1 - this.v.y) / 2) * this.h;
      const vivo = codigo < 10 ? !this.vivos.size : !this.vivos.size || this.vivos.has(codigo);
      const op = !mostrar || (this.w < 760 && pxPorU < 5.9 && !this.vivos.size) ? 0 : vivo ? 1 : pxPorU > 11 ? 0.45 : 0;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      el.style.opacity = String(op);
      el.style.setProperty("--r", `${((this.gemas.get(codigo)?.r ?? 1) * pxPorU * (this.foco.sel === codigo ? 1.95 : this.conMarcas ? 1.45 : 1.1)).toFixed(1)}px`);
      const oculto = !mostrar;
      if (el.inert !== oculto) el.inert = oculto;
    }
  }

  destruir() {
    cancelAnimationFrame(this.cuadro);
    this.limpiar.forEach((f) => f());
    this.escena.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose?.();
    });
    this.horneado.dispose();
    this.renderer.dispose();
  }
}
