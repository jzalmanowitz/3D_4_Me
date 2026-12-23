import * as THREE from 'three';
import { drawn } from '../core/look';
import type { Node } from '../core/types';

/** Groups and meshes are built once and stretched by the scene graph, so resizing them is instant. */
const elastic = (n: Node) => (n.kind === 'group' || n.kind === 'mesh') && !n.texture;
const attr = (g: THREE.BufferGeometry, name: string, a?: Float32Array) => { if (a) g.setAttribute(name, new THREE.BufferAttribute(a, 3)); return g; };
/** The surface, and its outline if it has one. */
export function buildGeometry(n: Node): { geo: THREE.BufferGeometry; edge: THREE.BufferGeometry | null } {
  const d = drawn(n), geo = attr(attr(attr(new THREE.BufferGeometry(), 'position', d.pos), 'normal', d.nor), 'color', d.col);
  return { geo, edge: d.edges ? attr(new THREE.BufferGeometry(), 'position', d.edges) : null };
}
export function applyTransform(o: THREE.Object3D, n: Node) {
  o.position.set(...n.pos); o.quaternion.set(...n.quat);
  const b = n.kind === 'group' ? n.baseSize! : [1, 1, 1]; if (elastic(n)) o.scale.set(n.size[0] / b[0], n.size[1] / b[1], n.size[2] / b[2]); else o.scale.set(1, 1, 1);
  if (n.flip) o.scale.x *= -1;
}
const FINISH: Record<string, THREE.MeshStandardMaterialParameters> = { Plastic: { roughness: 0.62, metalness: 0.02 }, Matte: { roughness: 1, metalness: 0 }, Glossy: { roughness: 0.12, metalness: 0.05 }, Metal: { roughness: 0.28, metalness: 0.95 }, Glass: { roughness: 0.05, metalness: 0, transparent: true, opacity: 0.38, side: THREE.DoubleSide } };
export const solidMaterial = (n: Node) => new THREE.MeshStandardMaterial({ color: n.multicolor && n.kind === 'group' ? '#ffffff' : n.color, vertexColors: !!(n.multicolor && n.kind === 'group'), ...(FINISH[n.finish ?? 'Plastic'] ?? FINISH.Plastic), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
export function holeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#8f9aa3', roughness: 0.9, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 16.0)); diffuseColor.a *= mix(0.45, 1.0, stripe); diffuseColor.rgb *= mix(1.15, 0.7, stripe);'); };
  return m;
}
/** Lamps for the workspace. Sun and Studio come in low from one side, which shows up bumps, and cast shadows. */
export function lamps(mode: string, reach: number): THREE.Group {
  const g = new THREE.Group(); if (mode !== 'Sun' && mode !== 'Studio') { lights(g); return g; }
  const sun = mode === 'Sun', key = new THREE.DirectionalLight(sun ? '#fff1d6' : '#ffffff', sun ? 3.4 : 2.7), r = Math.max(reach, 40); key.position.set(...((sun ? [-1.1, -0.55, 0.85] : [-0.9, -0.9, 1.5]).map(v => v * r * 2) as [number, number, number])); key.castShadow = true;
  const c = key.shadow.camera; c.left = c.bottom = -r * 1.5; c.right = c.top = r * 1.5; c.near = 1; c.far = r * 8; key.shadow.mapSize.set(2048, 2048); key.shadow.normalBias = r / 700; key.shadow.radius = sun ? 2 : 5; g.add(key, key.target, new THREE.HemisphereLight(sun ? '#dcebff' : '#ffffff', '#a89f8d', sun ? 0.75 : 0.6));
  if (!sun) { const rim = new THREE.DirectionalLight('#cfe0ff', 1.3); rim.position.set(r, r * 1.6, r * 0.8); g.add(rim); } return g;
}
export function lights(scene: THREE.Object3D) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9b2a4', 1.9));
  const k = new THREE.DirectionalLight('#ffffff', 2.1); k.position.set(-60, -110, 160); scene.add(k);
  const f = new THREE.DirectionalLight('#dfeaff', 0.7); f.position.set(120, 60, 40); scene.add(f);
}
/** Small pictures for the shape palette, made by the same engine that builds the shapes. */
export function pictures(nodes: Node[], px = 112): string[] {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(px, px, false);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500); cam.up.set(0, 0, 1); cam.position.set(-0.55, -1, 0.75); cam.lookAt(0, 0, 0);
  const out = nodes.map(n => {
    const s = new THREE.Scene(); lights(s); const g = buildGeometry(n).geo, m = n.hole ? holeMaterial() : solidMaterial(n), o = new THREE.Mesh(g, m); applyTransform(o, { ...n, pos: [0, 0, 0] }); s.add(o);
    const k = Math.hypot(...n.size) * 0.5; cam.left = cam.bottom = -k; cam.right = cam.top = k; cam.updateProjectionMatrix(); r.render(s, cam); const u = r.domElement.toDataURL(); g.dispose(); m.dispose(); return u;
  });
  r.dispose(); r.forceContextLoss(); return out;
}
