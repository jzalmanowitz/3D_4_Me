import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { isReady, isSlow, quickBounds as bounds, quickBoundsOf as boundsOf } from '../core/engine';
import * as ops from '../core/ops';
import { piecesAt, type Note } from '../core/notes';
import { WORLD, type Node, type Vec3 } from '../core/types';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { geometryKey } from '../core/look';
import { applyTransform, buildGeometry, holeMaterial, lamps, solidMaterial } from './render';
import type { Store } from './store';
import { fail, h } from './dom';
import { Cancelled, prepare } from './work';

interface Item { mesh: THREE.Mesh; edges: THREE.LineSegments | null; key: string; look: string; size: Vec3 }
interface Hit { id: string; point: THREE.Vector3; normal: THREE.Vector3 }
export type Mode = 'select' | 'plane' | 'measure' | 'align' | 'edge' | 'note';
const V = (v: Vec3) => new THREE.Vector3(...v), arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

export class Viewport {
  readonly el: HTMLElement; mode: Mode = 'select'; onMode = () => {};
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private items = new Map<string, Item>(); private group = new THREE.Group();
  private persp = new THREE.PerspectiveCamera(38, 1, 1, 8000); private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -4000, 8000); camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  private controls: OrbitControls; private grid = new THREE.Group(); private gridKey = ''; private dirty = true; private alive = true; private overlay = h('div', { class: 'overlay' }); private cube = h('div', { class: 'cube' });
  private handles: { el: HTMLElement; at: () => THREE.Vector3; shift?: [THREE.Vector3, number] }[] = []; private handleKey = ''; private box: THREE.LineSegments; private rule: THREE.Line; private rulePts: THREE.Vector3[] = []; private busy = false; private ro: ResizeObserver;

  private lamp = new THREE.Group(); private lampKey = ''; private ground: THREE.Mesh;
  private room: THREE.Texture | null = null;
  private relight() {
    // Reflections cost start-up time on machines without a graphics card, so make them only when something shows them.
    const { light = 'Soft', planeW, planeD } = this.store.settings, shiny = light !== 'Soft' || this.store.nodes.some(n => /Glossy|Metal|Glass/.test(n.finish ?? '')), k = `${light}|${planeW}|${planeD}|${shiny}`; if (k === this.lampKey) return; this.lampKey = k;
    this.lamp.traverse(o => { (o as THREE.DirectionalLight).shadow?.dispose?.(); }); this.scene.remove(this.lamp); this.lamp = lamps(light, Math.max(planeW, planeD) / 2); this.scene.add(this.lamp); this.ground.visible = light !== 'Soft'; this.ground.scale.set(planeW, planeD, 1); this.scene.environmentIntensity = light === 'Soft' ? 0.25 : 0.4;
    if (shiny && !this.room) { const pm = new THREE.PMREMGenerator(this.renderer), r = new RoomEnvironment(); this.room = pm.fromScene(r, 0.04, 0.1, 100, { size: 64 }).texture; pm.dispose(); r.dispose(); } this.scene.environment = shiny ? this.room : null;
  }
  constructor(private store: Store) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true }); this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const c = this.renderer.domElement; c.tabIndex = 0; c.setAttribute('aria-label', '3D workspace');
    this.el = h('div', { class: 'viewport' }, c, this.ink, this.overlay, this.pins, h('div', { class: 'cube-wrap' }, this.cube));
    this.persp.up.set(0, 0, 1); this.ortho.up.set(0, 0, 1);
    // Registered before OrbitControls so a press on a shape can claim the gesture first.
    c.addEventListener('pointerdown', e => this.down(e)); c.addEventListener('contextmenu', e => e.preventDefault());
    this.controls = new OrbitControls(this.persp, c); this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; this.controls.zoomToCursor = true; this.controls.maxDistance = 4000; this.controls.minDistance = 2;
    this.controls.addEventListener('change', () => this.invalidate());
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.scene.add(this.grid, this.group, this.lamp);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28, depthWrite: false })); this.ground.receiveShadow = true; this.ground.renderOrder = -1; this.scene.add(this.ground);
    this.box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: '#0f8b8d', depthTest: false, transparent: true, opacity: 0.8 })); this.box.renderOrder = 5; this.box.visible = false;
    this.rule = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#d1345b', depthTest: false })); this.rule.renderOrder = 6; this.rule.visible = false; this.scene.add(this.box, this.rule);
    this.buildCube(); this.home(); store.subscribe(() => this.sync());
    addEventListener('themechange', this.theme); this.theme();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.el);
    const loop = () => { if (!this.alive) return; requestAnimationFrame(loop); if (this.dirty) { this.dirty = false; this.draw(); } }; loop();
  }
  dispose() { this.alive = false; this.ro.disconnect(); this.controls.dispose(); this.room?.dispose(); removeEventListener('themechange', this.theme); for (const i of this.items.values()) this.drop(i); this.renderer.dispose(); this.renderer.forceContextLoss(); }
  invalidate() { this.dirty = true; }
  /* Slow shapes are built by the worker. Until one is ready its old shape stays, stretched to the new size. */
  private failed = new Set<string>(); private wanted: Node[] = []; private building = false; onBuilt = () => {};
  get pending() { return this.building || this.wanted.length > 0; }
  private async build() {
    if (this.building) return; this.building = true;
    try { while (this.wanted.length && this.alive) { const batch = this.wanted.slice(0, 1); await prepare(batch).catch(e => { if (e instanceof Cancelled) return; this.failed.add(geometryKey(batch[0])); if (this.alive) fail(e); }); if (this.alive) this.store.touch(); } } finally { this.building = false; }
    if (this.alive) this.onBuilt();
  }
  private theme = () => { this.scene.background = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--stage').trim() || '#e9eeec'); this.gridKey = ''; this.sync(); };
  private resize() { const w = this.el.clientWidth || 1, hh = this.el.clientHeight || 1; this.renderer.setSize(w, hh); this.persp.aspect = w / hh; this.persp.updateProjectionMatrix(); this.fitOrtho(); this.draw(); }
  private fitOrtho() { const d = this.camera.position.distanceTo(this.controls.target), hh = d * Math.tan((this.persp.fov * Math.PI) / 360), w = hh * this.persp.aspect; Object.assign(this.ortho, { left: -w, right: w, top: hh, bottom: -hh }); this.ortho.updateProjectionMatrix(); }

  /* ---- scene ---- */
  private drop(i: Item) { this.group.remove(i.mesh); i.mesh.geometry.dispose(); (i.mesh.material as THREE.Material).dispose(); if (i.edges) { i.edges.geometry.dispose(); (i.edges.material as THREE.Material).dispose(); } }
  sync() {
    const seen = new Set<string>(), sel = new Set(this.store.selection), wanted: Node[] = [];
    for (const n of this.store.nodes) {
      seen.add(n.id); let it = this.items.get(n.id); const key = geometryKey(n), look = `${n.color}|${n.hole}|${n.multicolor}|${n.finish}`;
      const shape: Node = { ...n, flip: false }, bad = this.failed.has(key), wait = it?.key !== key && !bad && isSlow(shape) && !isReady(shape); if (wait) wanted.push(shape);
      if (!it || (it.key !== key && !wait && !bad) || it.look !== look) {
        try {
          const keep = it && (it.key === key || wait || bad), { geo, edge } = keep ? { geo: it!.mesh.geometry.clone(), edge: it!.edges?.geometry.clone() ?? null } : wait || bad ? { geo: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), edge: new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)) } : buildGeometry(n), mesh = new THREE.Mesh(geo, n.hole ? holeMaterial() : solidMaterial(n)); mesh.userData.id = n.id; mesh.castShadow = !n.hole && n.finish !== 'Glass'; mesh.receiveShadow = !n.hole;
          const edges = edge ? new THREE.LineSegments(edge, new THREE.LineBasicMaterial({ transparent: true })) : null; if (edges) mesh.add(edges);
          if (it) this.drop(it); it = { mesh, edges, key: keep ? it!.key : wait || bad ? '' : key, look, size: keep ? it!.size : wait || bad ? [1, 1, 1] : n.kind === 'group' && !n.texture ? n.baseSize! : n.size }; if (!it.key) (mesh.material as THREE.MeshStandardMaterial).setValues({ transparent: true, opacity: 0.25, vertexColors: false }); this.items.set(n.id, it); this.group.add(mesh);
        } catch (e) { this.failed.add(key); fail(e); continue; }
      }
      applyTransform(it.mesh, n); if (it.key !== key) { it.mesh.scale.set(n.size[0] / it.size[0], n.size[1] / it.size[1], n.size[2] / it.size[2]); if (n.flip) it.mesh.scale.x *= -1; } it.mesh.visible = !n.hidden; it.mesh.renderOrder = n.hole ? 2 : n.finish === 'Glass' ? 1 : 0;
      const on = sel.has(n.id); if (it.edges) { const m = it.edges.material as THREE.LineBasicMaterial; m.color.set(on ? '#0f8b8d' : '#10222a'); m.opacity = on ? 1 : 0.32; }
      const mat = it.mesh.material as THREE.MeshStandardMaterial; mat.emissive.set(on ? '#0f8b8d' : '#000000'); mat.emissiveIntensity = on ? 0.16 : 0;
    }
    for (const [id, i] of this.items) if (!seen.has(id)) { this.drop(i); this.items.delete(id); }
    this.wanted = wanted; if (wanted.length) void this.build();
    this.relight(); this.buildGrid(); this.buildHandles(); this.invalidate();
  }
  private buildGrid() {
    const { planeW: w, planeD: d } = this.store.settings, f = this.store.frame, k = `${w}|${d}`; this.grid.position.set(...f.pos); this.grid.quaternion.set(...f.quat);
    if (k === this.gridKey) return; this.gridKey = k;
    this.grid.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); }); this.grid.clear();
    const css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(n).trim(), step = Math.max(w, d) > 500 ? 10 : 1, fine: number[] = [], bold: number[] = [];
    for (let x = 0; x <= w / 2; x += step) for (const s of x ? [-x, x] : [0]) (Math.round(x) % (step * 10) ? fine : bold).push(s, -d / 2, 0, s, d / 2, 0);
    for (let y = 0; y <= d / 2; y += step) for (const s of y ? [-y, y] : [0]) (Math.round(y) % (step * 10) ? fine : bold).push(-w / 2, s, 0, w / 2, s, 0);
    bold.push(-w / 2, -d / 2, 0, w / 2, -d / 2, 0, w / 2, -d / 2, 0, w / 2, d / 2, 0, w / 2, d / 2, 0, -w / 2, d / 2, 0, -w / 2, d / 2, 0, -w / 2, -d / 2, 0);
    const line = (p: number[], c: string, o: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); l.renderOrder = -1; this.grid.add(l); };
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: col('--plane') || '#ffffff', transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })); p.renderOrder = -2; this.grid.add(p);
    line(fine, col('--grid') || '#99aaaa', 0.16); line(bold, col('--grid') || '#99aaaa', 0.6);
  }
  private draw() {
    this.renderer.render(this.scene, this.camera);
    for (const x of this.handles) { const p = this.toScreen(x.at()); if (x.shift) { const c = this.toScreen(x.shift[0]), dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1; p.x += (dx / l) * x.shift[1]; p.y += (dy / l) * x.shift[1]; } x.el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%)`; x.el.style.visibility = p.z > 1 ? 'hidden' : ''; }
    this.drawMarks();
    const e = new THREE.Matrix4().extractRotation(this.camera.matrixWorldInverse).elements; this.cube.style.transform = `matrix3d(${e[0]},${-e[1]},${e[2]},0,${e[4]},${-e[5]},${e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`;
  }
  /** Picture for the gallery, without grid lines, handles or selection colours. */
  snapshot(): string {
    const sel = this.store.selection; this.store.selection = []; this.sync(); const b = this.box.visible, r = this.rule.visible; this.box.visible = this.rule.visible = false; this.camera.updateMatrixWorld(); this.renderer.render(this.scene, this.camera);
    const c = h('canvas', { width: 480, height: 360 }), s = this.renderer.domElement, k = Math.min(s.width / 4, s.height / 3); c.getContext('2d')!.drawImage(s, (s.width - k * 4) / 2, (s.height - k * 3) / 2, k * 4, k * 3, 0, 0, 480, 360);
    this.store.selection = sel; this.box.visible = b; this.rule.visible = r; this.sync(); this.draw(); return c.toDataURL('image/png');
  }

  /* ---- camera ---- */
  private buildCube() {
    const F: [string, Vec3, Vec3][] = [['Front', [0, -1, 0], [0, 0, 1]], ['Back', [0, 1, 0], [0, 0, 1]], ['Left', [-1, 0, 0], [0, 0, 1]], ['Right', [1, 0, 0], [0, 0, 1]], ['Top', [0, 0, 1], [0, 1, 0]], ['Under', [0, 0, -1], [0, -1, 0]]];
    for (const [name, n, u] of F) { const N = V(n), U = V(u), R = U.clone().cross(N), k = 26; this.cube.append(h('button', { style: `transform:matrix3d(${arr(R)},0,${arr(U.clone().negate())},0,${n},0,${arr(N.multiplyScalar(k))},1)`, title: `View: ${name}`, onclick: () => this.look(n) }, name)); }
  }
  look(dir: Vec3) { const t = this.controls.target, d = this.camera.position.distanceTo(t), v = V(dir); if (Math.abs(v.z) > 0.99 && !v.x && !v.y) v.y = -0.0001 * Math.sign(v.z || 1); this.camera.position.copy(t).addScaledVector(v.normalize(), d); this.controls.update(); this.invalidate(); }
  home() { this.controls.target.set(0, 0, 8); this.camera.position.set(-75, -150, 115); this.zoom1(); }
  private zoom1() { this.ortho.zoom = 1; this.fitOrtho(); this.controls.update(); this.invalidate(); }
  /** How many pixels on the left a panel covers, so fitting can use the space beside it. */
  covered = () => 0;
  fit() {
    const ns = this.store.selected.length ? this.store.selected : this.store.nodes.filter(n => !n.hidden); if (!ns.length) return this.home();
    const b = boundsOf(ns, WORLD), c = V(b.min).add(V(b.max)).multiplyScalar(0.5), r = Math.max(V(b.max).sub(V(b.min)).length() / 2, 4), dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const { clientWidth: w, clientHeight: tall } = this.el, side = w > 2 * this.covered() ? this.covered() : 0, half = (this.persp.fov * Math.PI) / 360, far = (r * 1.35) / Math.sin(half) / Math.min(1, (w - side) / tall);
    // Look a little to the left of the middle, so the design lands in the middle of the free space.
    c.addScaledVector(new THREE.Vector3(0, 0, 1).cross(dir).normalize(), (-side * far * Math.tan(half)) / tall || 0);
    this.controls.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, far); this.zoom1();
  }
  get isOrtho() { return this.camera === this.ortho; }
  toggleOrtho() { const to = this.isOrtho ? this.persp : this.ortho; to.position.copy(this.camera.position); to.quaternion.copy(this.camera.quaternion); this.camera = to; this.controls.object = to; this.zoom1(); }

  /* ---- maths ---- */
  private toScreen(p: THREE.Vector3) { const q = p.clone().project(this.camera); return new THREE.Vector3(((q.x + 1) / 2) * this.el.clientWidth, ((1 - q.y) / 2) * this.el.clientHeight, q.z); }
  pagePoint(p: Vec3): number[] { this.camera.updateMatrixWorld(); const s = this.toScreen(V(p)), r = this.el.getBoundingClientRect(); return [Math.round(r.left + s.x), Math.round(r.top + s.y)]; }
  private caster(e: { clientX: number; clientY: number }) { const r = this.el.getBoundingClientRect(), c = new THREE.Raycaster(); this.camera.updateMatrixWorld(); c.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera); return c; }
  onEdge = (_id: string, _at: Vec3) => {};
  private pick(e: PointerEvent | MouseEvent, solid = false): Hit | null {
    const skip = new Set(solid ? this.store.nodes.filter(n => n.hole || n.kind === 'cove').map(n => n.id) : []);
    this.group.updateMatrixWorld(true); const hit = this.caster(e).intersectObjects([...this.items.values()].filter(i => i.mesh.visible && !skip.has(i.mesh.userData.id)).map(i => i.mesh), false)[0]; if (!hit) return null;
    const o = hit.object as THREE.Mesh, normal = hit.face!.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(o.matrixWorld)).normalize(); return { id: o.userData.id, point: hit.point, normal };
  }
  private onPlane(e: { clientX: number; clientY: number }, through: THREE.Vector3): THREE.Vector3 | null { const n = ops.frameAxis(this.store.frame, 2); return this.caster(e).ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, through), new THREE.Vector3()); }
  /** How far along a line the pointer is. */
  private along(e: PointerEvent, o: THREE.Vector3, d: THREE.Vector3): number { const r = this.caster(e).ray, w = o.clone().sub(r.origin), b = d.dot(r.direction), den = 1 - b * b; return den < 1e-4 ? 0 : (b * r.direction.dot(w) - d.dot(w)) / den; }
  private snap = (v: number) => { const s = this.store.settings.snap; return s ? Math.round(v / s) * s : v; };
  /** Workplane position (in workplane coordinates) under a point on screen, or null when outside the view. */
  dropPoint(e: { clientX: number; clientY: number }): Vec3 | null {
    const r = this.el.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return null;
    const p = this.onPlane(e, V(this.store.frame.pos)); if (!p) return [0, 0, 0]; const q = ops.toFrame(this.store.frame, arr(p)); return [this.snap(q[0]), this.snap(q[1]), 0];
  }

  /* ---- gestures ---- */
  private replaying = false; private touch: PointerEvent | null = null; private before: string[] = []; private stopDrag = () => {};
  private drag(e: PointerEvent, move: (e: PointerEvent) => void, end: (e: PointerEvent, cancelled: boolean) => void) {
    const t = e.target as HTMLElement; t.setPointerCapture(e.pointerId); this.busy = true; this.controls.enabled = false; this.touch = e.pointerType === 'touch' && t === this.renderer.domElement ? e : null; this.stopDrag = () => done(e, true);
    const mv = (x: PointerEvent) => { if (x.pointerId === e.pointerId && this.touch) this.touch = x; if (x.pointerId === e.pointerId) try { move(x); } catch (err) { fail(err); } };
    const done = (x: PointerEvent, c: boolean) => { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true); this.busy = false; this.touch = null; this.controls.enabled = true; end(x, c); this.handleKey = ''; this.sync(); };
    const up = (x: PointerEvent) => { if (x.pointerId === e.pointerId) done(x, false); }, cancel = (x: PointerEvent) => { if (x.pointerId === e.pointerId) done(x, true); }, key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); done(e, true); } };
    t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', cancel); addEventListener('keydown', key, true);
  }
  setMode(m: Mode) { this.mode = this.mode === m ? 'select' : m; this.rulePts = []; this.rule.visible = false; this.el.dataset.mode = this.mode; this.handleKey = ''; this.sync(); this.onMode(); }
  private down(e: PointerEvent) {
    if (this.replaying) return;
    // A second finger means pinch: put the part back and let the camera controls have both fingers.
    if (this.busy && e.pointerType === 'touch' && this.touch) { const first = this.touch, back = this.before; this.stopDrag(); this.store.select(back); this.replaying = true; try { this.renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', { pointerId: first.pointerId, pointerType: 'touch', clientX: first.clientX, clientY: first.clientY, button: 0, buttons: 1, isPrimary: true })); } finally { this.replaying = false; } return; }
    this.before = this.store.selection; if (e.button !== 0 || this.busy) return; (e.target as HTMLElement).focus({ preventScroll: true }); const hit = this.pick(e, this.mode === 'edge'), s = this.store;
    if (this.mode === 'edge') { if (hit) this.onEdge(hit.id, arr(hit.point)); return; }
    if (this.mode === 'note') return this.startMark(e);
    if (this.mode === 'plane') {
      if (!hit) s.setFrame(WORLD); else { const q = new THREE.Quaternion(); const z = new THREE.Vector3(0, 0, 1); if (hit.normal.z < -0.9999) q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI); else q.setFromUnitVectors(z, hit.normal); s.setFrame({ pos: ops.tidy(arr(hit.point)), quat: [q.x, q.y, q.z, q.w] }); }
      return this.setMode('select');
    }
    if (this.mode === 'measure') { const p = hit ? this.nearCorner(hit, e) : this.onPlane(e, V(s.frame.pos)); if (p) { if (this.rulePts.length > 1) this.rulePts = []; this.rulePts.push(p); this.rule.visible = this.rulePts.length > 1; if (this.rule.visible) this.rule.geometry.setFromPoints(this.rulePts); this.handleKey = ''; this.sync(); } return; }
    if (hit) return this.startMove(e, hit); if (e.pointerType === 'touch') { s.select([]); return; }
    const r = this.el.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, m = h('div', { class: 'marquee' }), was = e.shiftKey ? s.selection : []; let on = false;
    this.drag(e, x => { const x1 = x.clientX - r.left, y1 = x.clientY - r.top; if (!on && Math.hypot(x1 - x0, y1 - y0) < 4) return; if (!on) { on = true; this.overlay.append(m); } Object.assign(m.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` }); }, (x, c) => {
      m.remove(); if (c) return; if (!on) return s.select(was); const x1 = x.clientX - r.left, y1 = x.clientY - r.top;
      s.select([...was, ...s.nodes.filter(n => !n.hidden && !n.locked).filter(n => { const b = bounds(n, WORLD), c = this.toScreen(V(b.min).add(V(b.max)).multiplyScalar(0.5)); return c.x >= Math.min(x0, x1) && c.x <= Math.max(x0, x1) && c.y >= Math.min(y0, y1) && c.y <= Math.max(y0, y1); }).map(n => n.id)]);
    });
  }
  /* ---- marks: loops drawn on the design, with a numbered pin ---- */
  private ink = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); private pins = h('div', { class: 'overlay pins' }); private marks: { note: Note; line: SVGPathElement; pin: HTMLElement }[] = [];
  onMark: (m: Omit<Note, 'id' | 'n' | 'text'>) => void = () => {}; onPin: (id: string) => void = () => {};
  setMarks(notes: Note[]) {
    if (notes.length === this.marks.length && notes.every((n, i) => n === this.marks[i].note)) return; this.ink.setAttribute('class', 'ink');
    const old = new Map(this.marks.map(m => [m.note.id, m])); this.marks = notes.map(note => { const o = old.get(note.id); old.delete(note.id); return o ? { ...o, note } : { note, line: document.createElementNS('http://www.w3.org/2000/svg', 'path'), pin: h('button', { class: 'pin', onclick: () => this.onPin(note.id) }) }; });
    for (const o of old.values()) { o.line.remove(); o.pin.remove(); }
    for (const { note: n, line, pin } of this.marks) { if (!line.parentNode) this.ink.append(line); if (!pin.parentNode) this.pins.append(pin); pin.textContent = n.done ? '✓' : String(n.n); pin.title = n.text || `Mark ${n.n}`; pin.setAttribute('aria-label', `${n.tip ? 'Tip' : 'Mark'} ${n.n}${n.done ? ', done' : ''}`); pin.classList.toggle('howto', !!n.tip); line.classList.toggle('howto', !!n.tip); pin.classList.toggle('done', !!n.done); line.style.display = n.done ? 'none' : ''; }
    this.invalidate();
  }
  private drawMarks() {
    for (const { note, line, pin } of this.marks) {
      const c = this.toScreen(V(note.pos)), p = note.path.map(q => this.toScreen(V(q))), off = c.z > 1 || p.some(q => q.z > 1), top = p.length ? p.reduce((a, b) => (b.y < a.y ? b : a)) : new THREE.Vector3(c.x + 12, c.y - 20, 0), xy = (q: THREE.Vector3) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
      line.setAttribute('d', off ? '' : p.length ? `M${p.map(xy).join('L')}Z` : `M${xy(c)}m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0`); pin.style.visibility = off ? 'hidden' : ''; pin.style.transform = `translate(${top.x}px,${top.y}px) translate(-50%,-50%)`;
    }
  }
  private startMark(e: PointerEvent) {
    const r = this.el.getBoundingClientRect(), pts: [number, number][] = [[e.clientX, e.clientY]], line = document.createElementNS('http://www.w3.org/2000/svg', 'path'); this.ink.setAttribute('class', 'ink'); this.ink.append(line);
    this.drag(e, x => { const l = pts[pts.length - 1]; if (Math.hypot(x.clientX - l[0], x.clientY - l[1]) < 3) return; pts.push([x.clientX, x.clientY]); line.setAttribute('d', `M${pts.map(p => `${p[0] - r.left} ${p[1] - r.top}`).join('L')}`); }, (_, cancelled) => { line.remove(); if (!cancelled) this.makeMark(pts); });
  }
  private makeMark(pts: [number, number][]) {
    const span = (k: number) => Math.max(...pts.map(p => p[k])) - Math.min(...pts.map(p => p[k])), loop = Math.max(span(0), span(1)) > 8, at = (x: number, y: number) => ({ clientX: x, clientY: y }) as MouseEvent; let hits: { hit: Hit; d: number }[] = [];
    const x0 = Math.min(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), mid: [number, number] = [x0 + span(0) / 2, y0 + span(1) / 2];
    if (!loop) { const hit = this.pick(at(...pts[0])); if (hit) hits.push({ hit, d: 0 }); }
    else {
      const inside = (x: number, y: number) => { let on = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) on = !on; } return on; };
      const step = Math.max(3, Math.sqrt((span(0) * span(1)) / 140)), grid: [number, number][] = []; for (let x = x0 + step / 2; x < x0 + span(0); x += step) for (let y = y0 + step / 2; y < y0 + span(1); y += step) if (inside(x, y)) grid.push([x, y]); if (!grid.length) grid.push(mid);
      // From the middle outwards, and never long enough to notice on a very detailed design.
      const far = (p: [number, number]) => Math.hypot(p[0] - mid[0], p[1] - mid[1]), t0 = performance.now(); grid.sort((a, b) => far(a) - far(b)); const order = [0, 1, 2, 3].flatMap(k => grid.filter((_, i) => i % 4 === k)); for (const p of order) { const hit = this.pick(at(...p)); if (hit) hits.push({ hit, d: far(p) }); if (performance.now() - t0 > 400) break; }
    }
    const votes = new Map<string, number>(); for (const { hit } of hits) votes.set(hit.id, (votes.get(hit.id) ?? 0) + 1); const ids = [...votes].sort((a, b) => b[1] - a[1]).map(([id]) => id), main = hits.filter(x => x.hit.id === ids[0]).sort((a, b) => a.d - b.d)[0]?.hit;
    const pos = main?.point ?? this.onPlane(at(...(loop ? mid : pts[0])), V(this.store.frame.pos)); if (!pos) return; const up = ops.frameAxis(this.store.frame, 2), away = this.camera.getWorldDirection(new THREE.Vector3()), flat = new THREE.Plane().setFromNormalAndCoplanarPoint(away, pos);
    const every = Math.max(1, Math.ceil(pts.length / 60)), path = loop ? pts.filter((_, i) => i % every === 0).flatMap(p => { const q = this.caster(at(...p)).ray.intersectPlane(flat, new THREE.Vector3()); return q ? [arr(q)] : []; }) : [], few = Math.max(1, Math.ceil(hits.length / 40)), tidy = (v: THREE.Vector3) => arr(v).map(x => Math.round(x * 1000) / 1000) as Vec3;
    const node = this.store.nodes.find(n => n.id === ids[0]); let pieces: string[] = []; if (node?.children) try { const h2 = hits.filter(x => x.hit.id === node.id), k = Math.max(1, Math.ceil(h2.length / 24)); pieces = piecesAt(node, h2.filter((_, i) => i % k === 0).map(x => arr(x.hit.point))); } catch { /* the object's name is enough */ }
    this.onMark({ pos: tidy(pos), normal: arr(main?.normal ?? up), from: arr(this.camera.position.clone().sub(pos)), path, spots: hits.filter((_, i) => i % few === 0).map(x => tidy(x.hit.point)), ids: [...new Set([...ids.slice(0, 1), ...pieces, ...ids])] });
  }
  /** Look at a mark from where it was drawn. */
  showMark(m: Note) { this.controls.target.set(...m.pos); this.camera.position.set(...m.pos).add(V(m.from)); this.zoom1(); }
  private nearCorner(hit: Hit, e: PointerEvent) {
    const o = this.items.get(hit.id)!.mesh, p = o.geometry.attributes.position as THREE.BufferAttribute, r = this.el.getBoundingClientRect(), m = new THREE.Vector2(e.clientX - r.left, e.clientY - r.top); let best = hit.point, d = 12; const v = new THREE.Vector3();
    if (p.count < 200000) for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (v.distanceTo(hit.point) > hit.point.distanceTo(this.camera.position) * 0.05) continue; const q = this.toScreen(v), l = Math.hypot(q.x - m.x, q.y - m.y); if (l < d) { d = l; best = v.clone(); } }
    return best;
  }
  private startMove(e: PointerEvent, hit: Hit) {
    const s = this.store, was = s.selection.includes(hit.id); if (e.shiftKey) s.select(was ? s.selection.filter(i => i !== hit.id) : [...s.selection, hit.id]); else if (!was) s.select([hit.id]);
    let nodes = s.selected.filter(n => !n.locked), on = false, all = s.nodes; const f = s.frame, x0 = e.clientX, y0 = e.clientY;
    this.drag(e, x => {
      if (!nodes.length || (!on && Math.hypot(x.clientX - x0, x.clientY - y0) < 4)) return;
      if (!on) { on = true; if (e.altKey) { nodes = nodes.map(ops.clone); all = [...all, ...nodes]; s.preview(all); s.select(nodes.map(n => n.id)); } }
      const p = this.onPlane(x, hit.point); if (!p) return; const a = ops.toFrame(f, arr(hit.point)), b = ops.toFrame(f, arr(p)), min = boundsOf(nodes, f).min; let d = [0, 1].map(i => this.snap(min[i] + b[i] - a[i]) - min[i]); if (x.shiftKey) d = Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
      const m = new Map(nodes.map(n => [n.id, ops.translateIn(n, f, [d[0], d[1], 0])])); s.preview(all.map(n => m.get(n.id) ?? n));
    }, (_, c) => { if (!on) return; if (c) s.cancelPreview(); else s.commit(s.nodes); });
  }

  /* ---- handles ---- */
  onDimension: (axis: number, v: number) => void = () => {}; onAlign: (axis: number, where: 0 | 1 | 2) => void = () => {}; format: (mm: number) => string = String; parse: (s: string) => number = Number;
  private buildHandles() {
    const s = this.store, sel = s.selected.filter(n => !n.hidden), free = sel.length > 0 && sel.every(n => !n.locked), one = sel.length === 1 ? sel[0] : null, f = s.frame;
    if (sel.length) {
      const b = boundsOf(sel, f), c = b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3; this.box.visible = true;
      if (one) { this.box.position.set(...one.pos); this.box.quaternion.set(...one.quat); this.box.scale.set(...one.size); } else { this.box.position.set(...ops.fromFrame(f, c)); this.box.quaternion.set(...f.quat); this.box.scale.set(...(b.max.map((v, i) => Math.max(v - b.min[i], 1e-3)) as Vec3)); }
    } else this.box.visible = false;
    const key = `${this.mode}|${free}|${sel.map(n => n.id)}|${f.quat}|${this.rulePts.length}`;
    if (key === this.handleKey) { for (const x of this.overlay.querySelectorAll<HTMLInputElement>('input.dim')) if (document.activeElement !== x) x.value = this.dimText(+x.dataset.axis!); return; }
    if (this.busy) return; this.handleKey = key; this.handles = []; this.overlay.replaceChildren();
    const add = (el: HTMLElement, at: () => THREE.Vector3, shift?: [THREE.Vector3, number]) => { this.overlay.append(el); this.handles.push({ el, at, shift }); };
    if (this.rulePts.length) { this.rulePts.forEach(p => add(h('i', { class: 'dot' }), () => p)); if (this.rulePts.length > 1) { const [a, b] = this.rulePts, m = a.clone().add(b).multiplyScalar(0.5), d = b.clone().sub(a); add(h('div', { class: 'measure' }, h('b', {}, this.format(d.length())), ` X ${this.format(Math.abs(d.x))}  Y ${this.format(Math.abs(d.y))}  Z ${this.format(Math.abs(d.z))}`), () => m); } }
    if (this.mode === 'measure' || this.mode === 'plane' || this.mode === 'note' || this.mode === 'edge' || !free) return;
    const fb = () => boundsOf(s.selected, f), at = (p: Vec3) => V(ops.fromFrame(f, p));
    if (this.mode === 'align') {
      if (sel.length < 2) return; const names = [['left', 'centre', 'right'], ['front', 'centre', 'back'], ['bottom', 'middle', 'top']];
      for (let ax = 0; ax < 3; ax++) for (const w of [0, 1, 2] as const) add(h('button', { class: `align a${ax}`, title: `Align ${names[ax][w]}`, 'aria-label': `Align ${names[ax][w]}`, onclick: () => this.onAlign(ax, w) }), () => { const b = fb(), pad = this.pixel(at(b.min)) * 26, p: Vec3 = ax === 0 ? [0, b.min[1] - pad, b.min[2]] : ax === 1 ? [b.max[0] + pad, 0, b.min[2]] : [b.min[0] - pad, b.max[1] + pad, 0]; p[ax] = [b.min[ax], (b.min[ax] + b.max[ax]) / 2, b.max[ax]][w]; return at(p); });
      return;
    }
    const knob = (cls: string, title: string, start: (e: PointerEvent) => void) => h('button', { class: `knob ${cls}`, title, 'aria-label': title, tabindex: -1, onpointerdown: (e: PointerEvent) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); start(e); } });
    if (one) {
      const cur = () => s.selected[0] ?? one, local = (p: Vec3) => { const n = cur(); return V([p[0] * n.size[0] / 2, p[1] * n.size[1] / 2, p[2] * n.size[2] / 2]).applyQuaternion(new THREE.Quaternion(...n.quat)).add(V(n.pos)); };
      // Labels sit on the edges nearest the viewer; height goes on the leftmost visible upright edge.
      const facing = (ax: number): Vec3 => {
        const n = cur(), c = this.camera.position.clone().sub(V(n.pos)).applyQuaternion(new THREE.Quaternion(...n.quat).invert()), x = c.x < 0 ? -1 : 1, y = c.y < 0 ? -1 : 1;
        if (ax < 2) return ax ? [x, 0, -1] : [0, y, -1];
        return this.toScreen(local([x, -y, 0])).x < this.toScreen(local([-x, y, 0])).x ? [x, -y, 0] : [-x, y, 0];
      };
      for (const x of [-1, 1]) for (const y of [-1, 1]) add(knob('corner', 'Resize (Shift keeps proportions, Alt from centre)', e => this.startResize(e, cur(), [x, y, 0])), () => local([x, y, -1]));
      for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) add(knob('side', 'Resize one side', e => this.startResize(e, cur(), [x, y, 0])), () => local([x, y, -1]));
      add(knob('top', 'Change height', e => this.startResize(e, cur(), [0, 0, 1])), () => local([0, 0, 1]));
      const up = ops.frameAxis(f, 2).dot(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...one.quat))); if (up < 0.999) add(knob('top', 'Change height', e => this.startResize(e, cur(), [0, 0, -1])), () => local([0, 0, -1]));
      for (let ax = 0; ax < 3; ax++) { const i = h('input', { class: 'dim', 'data-axis': ax, value: this.dimText(ax), 'aria-label': ['Width', 'Depth', 'Height'][ax], inputmode: 'decimal' }); i.addEventListener('focus', () => i.select()); i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = this.dimText(ax); i.blur(); } }); i.addEventListener('change', () => { const v = this.parse(i.value); if (v > 0) this.onDimension(ax, v); i.value = this.dimText(ax); }); add(i, () => local(facing(ax))); const rec = this.handles.at(-1)!, base = rec.at; rec.at = () => { const n = cur(), p = base(), out = p.clone().sub(V(n.pos)); if (ax < 2) out.sub(local([0, 0, -1]).sub(V(n.pos))); out.normalize(); return p.addScaledVector(out, this.pixel(p) * (ax < 2 ? 34 : 38)); }; }
    } else for (const x of [0, 1]) for (const y of [0, 1]) add(knob('corner', 'Resize together', e => this.startScale(e, x, y)), () => { const b = fb(); return at([[b.min, b.max][x][0], [b.min, b.max][y][1], b.min[2]]); });
    add(knob('lift', 'Raise or lower', e => this.startLift(e)), () => { const b = fb(), p = at([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]); return p.addScaledVector(ops.frameAxis(f, 2), this.pixel(p) * 34); });
    const spots: ((b: { min: Vec3; max: Vec3 }) => Vec3)[] = [b => [b.max[0], (b.min[1] + b.max[1]) / 2, b.max[2]], b => [(b.min[0] + b.max[0]) / 2, b.min[1], b.max[2]], b => [b.max[0], b.min[1], b.min[2]]];
    spots.forEach((sp, ax) => add(knob(`turn t${ax}`, `Turn around ${'XYZ'[ax]} (Shift for 1° steps)`, e => this.startTurn(e, ax)), () => { const b = fb(), p = at(sp(b)), c = at(b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3), o = p.clone().sub(c).normalize(); return p.addScaledVector(o, this.pixel(p) * 44); }));
  }
  private dimText(ax: number) { const n = this.store.selected[0]; return n ? this.format(n.size[ax]) : ''; }
  private pixel(p: THREE.Vector3) { return this.isOrtho ? (this.ortho.top * 2) / this.ortho.zoom / this.el.clientHeight : (2 * Math.tan((this.persp.fov * Math.PI) / 360) * Math.max(1, p.clone().applyMatrix4(this.camera.matrixWorldInverse).z * -1)) / this.el.clientHeight; }
  private finish = (_: PointerEvent, c: boolean) => { this.tip(null); if (c) this.store.cancelPreview(); else this.store.commit(this.store.nodes); };
  private tip(t: string | null, e?: PointerEvent) { let x = this.el.querySelector<HTMLElement>('.tip'); if (!t) return x?.remove(); if (!x) this.el.append((x = h('div', { class: 'tip' }))); x.textContent = t; const r = this.el.getBoundingClientRect(); x.style.transform = `translate(${e!.clientX - r.left + 18}px,${e!.clientY - r.top - 30}px)`; }
  private startResize(e: PointerEvent, n: Node, sign: Vec3) {
    const q = new THREE.Quaternion(...n.quat), ax = [0, 1, 2].map(i => new THREE.Vector3(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(q)), h0 = V(sign.map((v, i) => (v * n.size[i]) / 2) as Vec3); if (!sign[2]) h0.z = -n.size[2] / 2; h0.applyQuaternion(q).add(V(n.pos));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(ax[2], h0), corner = sign[0] && sign[1], solo = [0, 1, 2].find(i => sign[i])!, grab = corner ? null : this.along(e, h0, ax[solo]);
    this.drag(e, x => {
      const size = [...n.size] as Vec3, k = x.altKey ? 2 : 1;
      if (corner) { const p = this.caster(x).ray.intersectPlane(plane, new THREE.Vector3()); if (!p) return; p.sub(h0); for (const i of [0, 1]) size[i] = n.size[i] + p.dot(ax[i]) * sign[i] * k; } else size[solo] = n.size[solo] + (this.along(x, h0, ax[solo]) - grab!) * sign[solo] * k;
      const min = this.store.settings.snap || 0.1; for (const i of [0, 1, 2]) if (sign[i]) size[i] = Math.max(min, this.snap(size[i]));
      let sg = sign; if (x.shiftKey) { const lead = corner && Math.abs(size[1] / n.size[1] - 1) > Math.abs(size[0] / n.size[0] - 1) ? 1 : solo, r = size[lead] / n.size[lead]; for (const i of [0, 1, 2]) size[i] = n.size[i] * r; sg = [sign[0], sign[1], sign[2] || 1]; } if (x.altKey) sg = [0, 0, sg[2] && !sign[2] ? 1 : 0];
      this.store.replace([ops.resize(n, size, sg)], true); this.tip([0, 1, 2].filter(i => sign[i] || x.shiftKey).map(i => this.format(size[i])).join(' × '), x);
    }, this.finish);
  }
  private startScale(e: PointerEvent, x: number, y: number) {
    const f = this.store.frame, ns = this.store.selected, b = boundsOf(ns, f), a: Vec3 = [x ? b.min[0] : b.max[0], y ? b.min[1] : b.max[1], b.min[2]], c: Vec3 = [x ? b.max[0] : b.min[0], y ? b.max[1] : b.min[1], b.min[2]], w = c[0] - a[0], d = c[1] - a[1], A = ops.fromFrame(f, a), C = V(ops.fromFrame(f, c));
    this.drag(e, m => { const p = this.onPlane(m, C); if (!p) return; const q = ops.toFrame(f, arr(p)), width = this.snap(Math.abs(w) * Math.max(0.02, ((q[0] - a[0]) * w + (q[1] - a[1]) * d) / (w * w + d * d))), k = Math.max(width, 0.1) / Math.abs(w); this.store.replace(ns.map(n => ops.scaleAbout(n, k, A)), true); this.tip(`${Math.round(k * 100)}%`, m); }, this.finish);
  }
  private startLift(e: PointerEvent) {
    const f = this.store.frame, ns = this.store.selected, b = boundsOf(ns, f), up = ops.frameAxis(f, 2), o = V(ops.fromFrame(f, [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]])), g = this.along(e, o, up);
    this.drag(e, x => { const z = this.snap(b.min[2] + this.along(x, o, up) - g); this.store.replace(ns.map(n => ops.translateIn(n, f, [0, 0, z - b.min[2]])), true); this.tip(`${this.format(z)} above plane`, x); }, this.finish);
  }
  private startTurn(e: PointerEvent, axis: number) {
    const f = this.store.frame, ns = this.store.selected, c = ops.pivot(ns), a = ops.frameAxis(f, axis), s = this.toScreen(V(c)), r = this.el.getBoundingClientRect();
    const sign = a.dot(this.camera.getWorldDirection(new THREE.Vector3())) > 0 ? 1 : -1, ang = (x: PointerEvent) => Math.atan2(x.clientY - r.top - s.y, x.clientX - r.left - s.x); let last = ang(e), sum = 0;
    this.drag(e, x => { let d = ang(x) - last; last += d; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; sum += d * sign; const st = x.shiftKey ? 1 : 15, deg = Math.round((sum * 180) / Math.PI / st) * st; this.store.replace(ns.map(n => ops.rotateAbout(n, a, (deg * Math.PI) / 180, c)), true); this.tip(`${deg}°`, x); }, this.finish);
  }
}
