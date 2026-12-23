import * as THREE from 'three';
import { localSurface, type Surface } from '../core/engine';
import type { Node } from '../core/types';

const CREASE = Math.cos((32 * Math.PI) / 180);
/** Flat faces stay flat and curves look smooth: average normals only across shallow edges. */
export function toGeometry(s: Surface, fallback: string | null): THREE.BufferGeometry {
  const { v, t } = s, nt = t.length / 3, fn = new Float32Array(t.length), area = new Float32Array(nt), start = new Uint32Array(v.length / 3 + 1);
  for (let f = 0; f < nt; f++) {
    const a = t[f * 3] * 3, b = t[f * 3 + 1] * 3, c = t[f * 3 + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z) || 1;
    fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l; area[f] = l;
    for (let j = 0; j < 3; j++) start[t[f * 3 + j] + 1]++;
  }
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const fill = start.slice(), faces = new Uint32Array(t.length);
  for (let i = 0; i < t.length; i++) faces[fill[t[i]]++] = (i / 3) | 0;
  const pos = new Float32Array(t.length * 3), nor = new Float32Array(t.length * 3);
  for (let i = 0; i < t.length; i++) {
    const p = t[i], f = ((i / 3) | 0) * 3, a = fn[f], b = fn[f + 1], c = fn[f + 2]; let x = 0, y = 0, z = 0;
    for (let k = start[p]; k < start[p + 1]; k++) { const g = faces[k] * 3; if (fn[g] * a + fn[g + 1] * b + fn[g + 2] * c >= CREASE) { const w = area[faces[k]]; x += fn[g] * w; y += fn[g + 1] * w; z += fn[g + 2] * w; } }
    const l = Math.hypot(x, y, z) || 1; nor.set([x / l, y / l, z / l], i * 3); pos.set([v[p * 3], v[p * 3 + 1], v[p * 3 + 2]], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (s.triColor) {
    const col = new Float32Array(t.length * 3), memo = new Map<string, THREE.Color>();
    for (let i = 0; i < t.length; i++) { const k = s.triColor[(i / 3) | 0] ?? fallback ?? '#888888'; let c = memo.get(k); if (!c) memo.set(k, (c = new THREE.Color(k))); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  return g;
}
/** Groups and meshes are built once and stretched by the scene graph, so resizing them is instant. */
const elastic = (n: Node) => n.kind === 'group' || n.kind === 'mesh';
const oid = new WeakMap<object, number>(); let next = 1;
const ref = (o: object) => { let i = oid.get(o); if (!i) oid.set(o, (i = next++)); return i; };
export const geometryKey = (n: Node) => n.kind === 'group' ? `g${ref(n.children!)}|${n.multicolor ? n.color : ''}|${n.op}` : n.kind === 'mesh' ? `m${n.mesh}` : `${n.kind}|${n.size}|${JSON.stringify(n.params)}`;
export function buildGeometry(n: Node): THREE.BufferGeometry {
  const base: Node = { ...n, flip: false, size: n.kind === 'group' ? n.baseSize! : n.kind === 'mesh' ? [1, 1, 1] : n.size };
  return toGeometry(localSurface(base), n.color);
}
export function applyTransform(o: THREE.Object3D, n: Node) {
  o.position.set(...n.pos); o.quaternion.set(...n.quat);
  const b = n.kind === 'group' ? n.baseSize! : [1, 1, 1]; if (elastic(n)) o.scale.set(n.size[0] / b[0], n.size[1] / b[1], n.size[2] / b[2]); else o.scale.set(1, 1, 1);
  if (n.flip) o.scale.x *= -1;
}
export const solidMaterial = (n: Node) => new THREE.MeshStandardMaterial({ color: n.multicolor && n.kind === 'group' ? '#ffffff' : n.color, vertexColors: !!(n.multicolor && n.kind === 'group'), roughness: 0.62, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
export function holeMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#8f9aa3', roughness: 0.9, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 16.0)); diffuseColor.a *= mix(0.45, 1.0, stripe); diffuseColor.rgb *= mix(1.15, 0.7, stripe);'); };
  return m;
}
export function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9b2a4', 1.9));
  const k = new THREE.DirectionalLight('#ffffff', 2.1); k.position.set(-60, -110, 160); scene.add(k);
  const f = new THREE.DirectionalLight('#dfeaff', 0.7); f.position.set(120, 60, 40); scene.add(f);
}
/** Small pictures for the shape palette, made by the same engine that builds the shapes. */
export function pictures(nodes: Node[], px = 112): string[] {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(px, px, false);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500); cam.up.set(0, 0, 1); cam.position.set(-0.55, -1, 0.75); cam.lookAt(0, 0, 0);
  const out = nodes.map(n => {
    const s = new THREE.Scene(); lights(s); const g = buildGeometry(n), m = n.hole ? holeMaterial() : solidMaterial(n), o = new THREE.Mesh(g, m); applyTransform(o, { ...n, pos: [0, 0, 0] }); s.add(o);
    const k = Math.hypot(...n.size) * 0.5; cam.left = cam.bottom = -k; cam.right = cam.top = k; cam.updateProjectionMatrix(); r.render(s, cam); const u = r.domElement.toDataURL(); g.dispose(); m.dispose(); return u;
  });
  r.dispose(); r.forceContextLoss(); return out;
}
