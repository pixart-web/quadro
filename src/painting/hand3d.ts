/**
 * Mão 3D articulada (Three.js) a pintar com os dedos.
 *
 * Modelo: «generic-hand» do projeto WebXR Input Profiles (© Amazon, licença MIT), com 25 articulações.
 * As articulações do modelo não estão encadeadas, por isso a cinemática direta de cada dedo
 * (MCP → PIP → DIP → ponta) é calculada aqui. O braço é posicionado por cinemática inversa a partir
 * de um ombro fora da tela. Tudo é função do tempo do áudio (via `handPose`) — determinístico.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PAINT } from '../config';
import type { PaintingPlan } from '../types';
import { HAND_HOME, handPose, type HandPose } from './hand';
import type { Ctx2D } from './strokes';

const W = PAINT.baseWidth;
const H = PAINT.baseHeight;
const MODEL_URL = '/models/hand-right.glb';
/** Escala do modelo (metros → px base): mão de ~0,18 m ≈ 300 px. */
const SCALE = 1700;
const CAMERA_DIST = 2600;
/** Ombro (coordenadas de mundo: x à direita, y para cima, z para o observador). */
const SHOULDER = new THREE.Vector3(W * 0.42, -H * 0.5 - 760, 760);
const UPPER_ARM = 900;
const FOREARM = 520;

type FingerName = 'index' | 'middle' | 'ring' | 'pinky' | 'thumb';
const JOINTS: Record<FingerName, string[]> = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: ['index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
  middle: ['middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
  ring: ['ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
  pinky: ['pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'],
};

interface Chain {
  palm: THREE.Vector3;
  bones: THREE.Object3D[];
  restPos: THREE.Vector3[];
  restQuat: THREE.Quaternion[];
  segs: THREE.Vector3[];
  axis: THREE.Vector3;
}

let modelBuffer: Promise<ArrayBuffer> | null = null;
function loadModelBuffer() {
  if (!modelBuffer)
    modelBuffer = fetch(MODEL_URL).then((r) => {
      if (!r.ok) throw new Error('Modelo da mão indisponível');
      return r.arrayBuffer();
    });
  return modelBuffer;
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class HandRig {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly root = new THREE.Group();
  private readonly holder = new THREE.Group();
  private readonly chains = {} as Record<FingerName, Chain>;
  private readonly forearm: THREE.Mesh;
  private readonly sleeve: THREE.Mesh;
  private readonly wristJoint: THREE.Mesh;
  private readonly paint: THREE.Mesh[] = [];
  private readonly paintMat: THREE.MeshPhysicalMaterial;
  private width: number;
  private height: number;
  private disposed = false;

  static async create(width: number, height: number): Promise<HandRig | null> {
    if (!webglAvailable()) return null;
    const buf = await loadModelBuffer();
    const gltf = await new GLTFLoader().parseAsync(buf.slice(0), '');
    return new HandRig(gltf.scene, width, height);
  }

  private constructor(model: THREE.Object3D, width: number, height: number) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    // câmara em perspetiva: o plano z = 0 coincide exatamente com a tela
    this.camera = new THREE.PerspectiveCamera((2 * Math.atan(H / 2 / CAMERA_DIST) * 180) / Math.PI, W / H, 10, 10000);
    this.camera.position.set(0, 0, CAMERA_DIST);
    this.camera.lookAt(0, 0, 0);

    // luz de atelier: janela quente acima à esquerda, enchimento frio, contraluz
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x6b5240, 0.9));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    key.position.set(-900, 1300, 1500);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbe6ff, 0.55);
    fill.position.set(1200, -200, 900);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffe2c8, 1.1);
    rim.position.set(600, 900, -1200);
    this.scene.add(rim);

    const skin = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#c98f72'),
      roughness: 0.58,
      metalness: 0,
      sheen: 0.55,
      sheenColor: new THREE.Color('#ffb7a0'),
      sheenRoughness: 0.55,
      clearcoat: 0.06,
      clearcoatRoughness: 0.6,
      side: THREE.DoubleSide,
    });
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        m.material = skin;
        m.frustumCulled = false;
        if (m.geometry && !m.geometry.attributes.normal) m.geometry.computeVertexNormals();
      }
    });
    this.holder.add(model);
    this.holder.scale.setScalar(SCALE);
    this.root.add(this.holder);
    this.scene.add(this.root);

    // cadeias dos dedos (posições/rotações de repouso no espaço do modelo)
    const palm = new THREE.Vector3(-1, 0, 0); // a palma está virada para −X no modelo
    for (const name of Object.keys(JOINTS) as FingerName[]) {
      const bones = JOINTS[name].map((j) => {
        const b = model.getObjectByName(j);
        if (!b) throw new Error(`Articulação em falta: ${j}`);
        return b;
      });
      const restPos = bones.map((b) => b.position.clone());
      const restQuat = bones.map((b) => b.quaternion.clone());
      const segs = [1, 2, 3].map((i) => restPos[i].clone().sub(restPos[i - 1]));
      const dir = restPos[3].clone().sub(restPos[0]).normalize();
      // o polegar fecha em direção ao centro da palma (e ao indicador)
      const n = name === 'thumb' ? new THREE.Vector3(-0.7, 0, 0.7).normalize() : palm;
      const axis = new THREE.Vector3().crossVectors(dir, n).normalize();
      this.chains[name] = { palm: n.clone(), bones, restPos, restQuat, segs, axis };
    }

    // volume do pulso: esconde a junção entre a mão e o antebraço
    this.wristJoint = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), skin);
    this.scene.add(this.wristJoint);

    // antebraço e manga
    // topo (+Y) = cotovelo, mais largo; base = pulso
    const armGeo = new THREE.CylinderGeometry(1.55, 1, 1, 40, 8, false);
    this.forearm = new THREE.Mesh(armGeo, skin);
    this.scene.add(this.forearm);
    const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color('#2b2b2e'), roughness: 0.92 });
    this.sleeve = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1, 1, 40, 1, false), cloth);
    this.scene.add(this.sleeve);

    // tinta nas pontas dos dedos
    this.paintMat = new THREE.MeshPhysicalMaterial({ color: 0x3355aa, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    for (let i = 0; i < 3; i++) {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), this.paintMat);
      blob.scale.set(14, 9, 14);
      this.scene.add(blob);
      this.paint.push(blob);
    }
  }

  setSize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
  }

  /**
   * Dobra uma cadeia: ângulos em radianos para MCP, PIP e DIP (negativo = hiperextensão ao pressionar),
   * e afastamento lateral (`spread`, positivo = para o lado do mindinho).
   */
  private bend(name: FingerName, a1: number, a2: number, a3: number, spread = 0) {
    const c = this.chains[name];
    const qs = new THREE.Quaternion().setFromAxisAngle(c.palm, spread);
    const axis = c.axis.clone().applyQuaternion(qs);
    const angles = [a1, a1 + a2, a1 + a2 + a3];
    const pos = c.restPos[0].clone();
    c.bones[0].position.copy(c.restPos[0]);
    c.bones[0].quaternion.copy(new THREE.Quaternion().setFromAxisAngle(axis, angles[0]).multiply(qs).multiply(c.restQuat[0]));
    for (let i = 1; i <= 3; i++) {
      const qa = new THREE.Quaternion().setFromAxisAngle(axis, angles[i - 1]).multiply(qs);
      pos.add(c.segs[i - 1].clone().applyQuaternion(qa));
      c.bones[i].position.copy(pos);
      const qb = new THREE.Quaternion().setFromAxisAngle(axis, angles[Math.min(i, 2)]).multiply(qs);
      c.bones[i].quaternion.copy(qb.multiply(c.restQuat[i]));
    }
  }

  private worldOf(name: FingerName, i: number) {
    return this.chains[name].bones[i].getWorldPosition(new THREE.Vector3());
  }

  /** Cilindro afunilado de `a` (raio r) para `b` (raio maior, definido na geometria). */
  private placeCylinder(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number) {
    const d = b.clone().sub(a);
    const len = d.length();
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    mesh.scale.set(r, len, r);
  }

  /** Coloca a mão para a pose e desenha-a (com sombra) sobre `ctx`. */
  draw(ctx: Ctx2D, pose: HandPose) {
    if (this.disposed || !pose.visible) return;
    const T = pose.T;
    const lift = pose.lift;
    const press = 1 - Math.min(1, lift * 2.2);

    // --- dedos: indicador e médio pintam, anelar e mindinho recolhidos, polegar acompanha ---
    const breathe = (f: number, p: number) => Math.sin(T * f + p) * 0.035;
    // dedos juntos e quase estendidos: indicador, médio e anelar assentam as polpas na tela
    this.bend('index', lerp(0.28, 0.04, press) + breathe(1.7, 0), lerp(0.3, 0.08, press), lerp(0.15, -0.18, press), lerp(0.12, 0.17, press));
    this.bend('middle', lerp(0.3, 0.05, press) + breathe(1.5, 1), lerp(0.32, 0.1, press), lerp(0.15, -0.15, press), 0.02);
    this.bend('ring', lerp(0.34, 0.08, press) + breathe(1.3, 2), lerp(0.36, 0.14, press), lerp(0.18, -0.1, press), lerp(-0.1, -0.15, press));
    this.bend('pinky', lerp(0.5, 0.3, press) + breathe(1.1, 3), 0.45, 0.25, -0.24);
    this.bend('thumb', lerp(0.55, 0.65, press), 0.35 + breathe(0.9, 4), 0.25);

    // --- orientação: a mão aponta para longe do ombro, com o pulso a arrastar atrás do movimento ---
    const cx = pose.x - W / 2;
    const cy = H / 2 - pose.y;
    let fx = cx - SHOULDER.x;
    let fy = cy - SHOULDER.y;
    const fl = Math.hypot(fx, fy) || 1;
    fx /= fl;
    fy /= fl;
    // inclinação ligeira na direção do traço
    const sx = Math.cos(pose.angle);
    const sy = -Math.sin(pose.angle);
    fx = fx * 0.8 + sx * 0.2;
    fy = fy * 0.8 + sy * 0.2;
    // arrasto: os dedos ficam para trás em relação à velocidade
    const vx = pose.vx;
    const vy = -pose.vy;
    const drag = Math.min(0.4, Math.hypot(vx, vy) / 2200);
    if (drag > 0.001) {
      const vl = Math.hypot(vx, vy);
      fx -= (vx / vl) * drag;
      fy -= (vy / vl) * drag;
    }
    const n2 = Math.hypot(fx, fy) || 1;
    fx /= n2;
    fy /= n2;
    const pitch = lerp(0.62, 0.3, lift) + Math.sin(T * 0.8) * 0.03;
    const roll = -0.22 + drag * 0.4 * Math.sign(-vx || 1) + Math.sin(T * 0.6) * 0.04;
    const zLift = lift * 110 + 6;
    const wristBone = this.chains.thumb.bones[0].parent!.getObjectByName('wrist')!;

    // coloca a mão com a direção (fx, fy); devolve vetores úteis
    const place = (dx: number, dy: number) => {
      // os dedos mergulham na tela; ao levantar a mão endireita-se
      const f = new THREE.Vector3(dx * Math.cos(pitch), dy * Math.cos(pitch), -Math.sin(pitch)).normalize();
      const zw = new THREE.Vector3(0, 0, 1);
      const back = zw.clone().sub(f.clone().multiplyScalar(zw.dot(f))).normalize();
      back.applyAxisAngle(f, roll);
      const yAxis = f.clone().negate();
      const zAxis = new THREE.Vector3().crossVectors(back, yAxis).normalize();
      const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
      this.holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
      this.root.position.set(0, 0, 0);
      this.root.updateMatrixWorld(true);
      // contacto: média das polpas do indicador, médio e anelar sobre o ponto do traço
      const contact = this.worldOf('index', 3).add(this.worldOf('middle', 3)).add(this.worldOf('ring', 3)).multiplyScalar(1 / 3);
      this.root.position.set(cx - contact.x, cy - contact.y, zLift - contact.z);
      this.root.updateMatrixWorld(true);
      const wrist = wristBone.getWorldPosition(new THREE.Vector3());
      // cotovelo por cinemática inversa (ombro → cotovelo → pulso)
      const toWrist = wrist.clone().sub(SHOULDER);
      const d = Math.min(toWrist.length(), UPPER_ARM + FOREARM - 1);
      const dir = toWrist.normalize();
      const cosA = (UPPER_ARM * UPPER_ARM + d * d - FOREARM * FOREARM) / (2 * UPPER_ARM * d);
      const angA = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const pole = new THREE.Vector3(1, -0.3, 0.7).normalize();
      const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      const elbow = SHOULDER.clone().addScaledVector(dir, Math.cos(angA) * UPPER_ARM).addScaledVector(perp, Math.sin(angA) * UPPER_ARM);
      return { f, back, wrist, elbow };
    };

    // a mão continua o antebraço: duas iterações mão → braço → mão
    let res = place(fx, fy);
    for (let it = 0; it < 2; it++) {
      let ax = res.wrist.x - res.elbow.x;
      let ay = res.wrist.y - res.elbow.y;
      const al = Math.hypot(ax, ay) || 1;
      ax /= al;
      ay /= al;
      // flexão do pulso: no máximo ~25° em relação ao antebraço
      let bx = ax * 0.72 + fx * 0.28;
      let by = ay * 0.72 + fy * 0.28;
      const bl = Math.hypot(bx, by) || 1;
      bx /= bl;
      by /= bl;
      res = place(bx, by);
    }
    const { f, back, wrist, elbow } = res;

    // antebraço a partir do pulso do modelo (ligeiramente dentro da mão), coberto pelo volume do pulso
    const forearmStart = wrist.clone().addScaledVector(f, 18);
    this.placeCylinder(this.forearm, forearmStart, elbow, 34);
    this.wristJoint.position.copy(wrist).addScaledVector(f, 6);
    this.wristJoint.quaternion.copy(this.holder.quaternion);
    this.wristJoint.scale.set(27, 34, 39);
    const sleeveStart = forearmStart.clone().lerp(elbow, 0.55);
    this.placeCylinder(this.sleeve, sleeveStart, elbow.clone().addScaledVector(elbow.clone().sub(forearmStart).normalize(), 300), 66);

    // --- tinta nas pontas ---
    const show = !!pose.color;
    if (pose.color) this.paintMat.color.setHSL(pose.color.h / 360, pose.color.s / 100, pose.color.l / 100, THREE.SRGBColorSpace);
    const tips: [FingerName, number][] = [
      ['index', 3],
      ['middle', 3],
      ['ring', 3],
    ];
    tips.forEach(([name, i], k) => {
      const p = this.worldOf(name, i);
      const blob = this.paint[k];
      blob.visible = show;
      blob.position.copy(p).addScaledVector(back, -6);
      blob.quaternion.copy(this.holder.quaternion);
      const s = k === 2 ? 0.85 : 1;
      blob.scale.set(15 * s, 10 * s, 15 * s);
    });

    this.renderer.render(this.scene, this.camera);

    // --- composição sobre o quadro: sombra projetada e mão ---
    const cw = (ctx.canvas as HTMLCanvasElement).width;
    const ch = (ctx.canvas as HTMLCanvasElement).height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const k = cw / W;
    const offX = (18 + lift * 70) * k;
    const offY = (24 + lift * 80) * k;
    if ('filter' in ctx) {
      ctx.filter = `blur(${Math.round((6 + lift * 16) * k)}px) brightness(0)`;
      ctx.globalAlpha = 0.26 - lift * 0.1;
      ctx.drawImage(this.canvas, offX, offY, cw, ch);
      ctx.filter = 'none';
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(this.canvas, 0, 0, cw, ch);
    ctx.restore();
  }

  dispose() {
    this.disposed = true;
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry?.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** Desenha a mão no instante T (sem efeito se o rig não estiver disponível). */
export function drawHand3D(rig: HandRig | null, ctx: Ctx2D, plan: PaintingPlan, T: number) {
  if (!rig || plan.gesture !== 'maos') return;
  rig.draw(ctx, handPose(plan, T));
}

export { HAND_HOME };
