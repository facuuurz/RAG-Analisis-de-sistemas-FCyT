import * as THREE from "three";
import { MATERIAS, porCodigo } from "../lib/plan";
import { ALTO, ANCHO, COSTA, X0, Z0, azar, serpentear, suave, trazarCauces, type Cauce } from "../lib/cauces";

// Dibuja la piedra con los ríos de oro. Es pesado, por eso se hace una sola
// vez en la compu de quien desarrolla y la web descarga la imagen terminada.

const RUIDO = /* glsl */ `
  float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; mat2 r=mat2(.8,.6,-.6,.8); for(int i=0;i<6;i++){ s+=a*vn(p); p=r*p*2.03+7.1; a*=.5; } return s; }
`;

function mascara(cauces: Cauce[], tam: number) {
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
  for (const e of cauces) trazar(e.puntos, e.ancho);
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
    const e = cauces[Math.floor(azar(i + 500) * cauces.length)];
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


let listo: { r: THREE.WebGLRenderer; mat: THREE.ShaderMaterial; e: THREE.Scene } | null = null;

/** Devuelve un azulejo en PNG. fx, fy, fw y fh son fracciones de la imagen completa. */
function azulejo(fx: number, fy: number, fw: number, fh: number, w: number, h: number) {
  if (!listo) {
    const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
    const tam = Math.min(8192, r.capabilities.maxTextureSize);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uM: { value: mascara(trazarCauces(), tam) }, uT: { value: new THREE.Vector2(ANCHO, ALTO) }, uCaja: { value: new THREE.Vector4() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=vec2(uv.x,1.-uv.y); gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: /* glsl */ `
        precision highp float; varying vec2 vUv; uniform sampler2D uM; uniform vec4 uCaja; uniform vec2 uT; ${RUIDO}
        // Distancia al núcleo más cercano: de ahí salen los anillos de la piedra.
        float nucleos(vec2 p){ vec2 i=floor(p),f=fract(p); float r=0.;
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=vec2(h21(i+g),h21(i+g+17.3)); float d=length(g+o-f); r+=exp(-7.*d); }
          return -log(r)/7.; }
        float campo(vec2 w){ vec2 q=vec2(fbm(w*.05),fbm(w*.05+31.7))-.5; return nucleos(w*.052+q*1.5)+(fbm(w*.13+q*2.)-.5)*.22; }
        float orilla(vec2 uv){ return texture2D(uM,uv).r; }
        void main(){
          vec2 w=(uCaja.xy+vUv*uCaja.zw)*uT;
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
          gl_FragColor=vec4(clamp(c,0.,1.),1.);
        }`,
      depthTest: false,
    });
    const e = new THREE.Scene();
    e.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    listo = { r, mat, e };
  }
  const { r, mat, e } = listo;
  r.setSize(w, h, false);
  mat.uniforms.uCaja.value.set(fx, fy, fw, fh);
  r.render(e, new THREE.Camera());
  return r.domElement.toDataURL("image/png");
}

Object.assign(window, { azulejo, proporcion: ALTO / ANCHO });
