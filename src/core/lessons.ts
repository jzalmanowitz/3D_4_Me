import { runCommands } from './commands';
import { bounds } from './engine';
import type { Note } from './notes';
import { pose } from './notes';
import { uid, WORLD, type Node, type Vec3 } from './types';

/**
 * Ready-made designs that show how simple shapes add up to something bigger. They are built
 * from the same commands anyone can use, so opening one gives a normal design to take apart.
 */
export interface Lesson { id: string; name: string; about: string; light?: string; build: (b: Builder) => void }
type Side = 'top' | 'front' | 'left' | 'right';
type More = Record<string, unknown>;
interface Tip { on: string; side: Side; text: string; /** Along from the middle of that side, in mm. */ off: Vec3 }

const SIDES: Record<Side, Vec3> = { top: [0, 0, 1], front: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0] };
export class Builder {
  nodes: Node[] = []; tips: Tip[] = [];
  /** Every piece by name, with where it stood before it went into a group. */
  private seen = new Map<string, { id: string; min: Vec3; max: Vec3 }>();
  constructor(readonly image?: string) {}
  run(c: More | More[]) { this.nodes = runCommands(this.nodes, c).nodes; }
  add(shape: string, name: string, size: Vec3, at: number[], color: string, more: More = {}) { this.run({ do: 'add', shape, name, size, at, color, ...more }); this.note(name); }
  hole(shape: string, name: string, size: Vec3, at: number[], more: More = {}) { this.run({ do: 'add', shape, name, size, at, hole: true, ...more }); this.note(name); }
  group(name: string, targets: string[]) { this.run({ do: 'group', targets, name }); this.note(name); }
  tip(on: string, side: Side, text: string, off: Vec3 = [0, 0, 0]) { this.tips.push({ on, side, text, off }); }
  private note(name: string) { const n = this.nodes.find(x => x.name === name)!, b = bounds(n, WORLD); this.seen.set(name, { id: n.id, min: b.min, max: b.max }); }
  notes(): Note[] {
    const holds = (n: Node, id: string): boolean => n.id === id || !!n.children?.some(c => holds(c, id));
    return this.tips.map((t, i) => {
      const s = this.seen.get(t.on); if (!s) throw new Error(`No piece called ${t.on}`); const top = this.nodes.find(n => holds(n, s.id))!, d = SIDES[t.side];
      const pos = s.min.map((v, k) => (d[k] > 0 ? s.max[k] : d[k] < 0 ? v : (v + s.max[k]) / 2) + t.off[k]) as Vec3;
      return { id: uid(), n: i + 1, text: t.text, tip: true, pos, normal: d, from: [d[0] * 70 - 45, d[1] * 40 - 90, 75], path: [], spots: [], ids: [...new Set([s.id, top.id])], anchor: top.id, ref: pose(top) };
    });
  }
}

function car(b: Builder) {
  const red = '#d9412b', glass = '#9fd3ee', dark = '#27313a', grey = '#8d98a3', arches: string[] = [];
  b.add('box', 'Lower body', [84, 36, 17], [0, 0, 6], red, { params: { radius: 4 }, finish: 'Glossy' });
  for (const [x, a] of [[-26, 'Front'], [26, 'Back']] as const) for (const [y, s] of [[-14, 'near'], [14, 'far']] as const) { const n = `${a} wheel arch, ${s}`; b.hole('cylinder', n, [21, 21, 10], [x, y, -1.5], { rotation: [90, 0, 0] }); arches.push(n); }
  b.group('Body', ['Lower body', ...arches]);
  b.add('cone', 'Windows', [50, 31, 13], [5, 0, 22], glass, { params: { sides: 4, top: 72 }, finish: 'Glossy' });
  b.add('box', 'Roof panel', [38, 24, 3], [5, 0, 34], red, { params: { radius: 1.4 }, finish: 'Glossy' });
  b.add('cone', 'Door pillar', [5, 31.8, 13], [7, 0, 22], red, { params: { sides: 4, top: 72 }, finish: 'Glossy' });
  b.group('Cabin', ['Windows', 'Roof panel', 'Door pillar']);
  const wheels: string[] = [];
  for (const [x, a] of [[-26, 'Front'], [26, 'Back']] as const) {
    b.add('cylinder', `${a} axle`, [4, 4, 30], [x, 0, 6.5], grey, { rotation: [90, 0, 0] }); wheels.push(`${a} axle`);
    for (const [y, s] of [[-14.5, 'near'], [14.5, 'far']] as const) { const t = `${a} tyre, ${s}`, r = `${a} rim, ${s}`; b.add('cylinder', t, [17, 17, 8], [x, y, 0], dark, { params: { bevel: 1.5 }, rotation: [90, 0, 0], finish: 'Matte' }); b.add('star', r, [11, 11, 9], [x, y, 3], '#e3e7ea', { params: { points: 5, inner: 50 }, rotation: [90, 0, 0], finish: 'Metal' }); wheels.push(t, r); }
  }
  b.group('Wheels and axles', wheels);
  b.add('box', 'Front bumper', [5, 34, 5], [-41.5, 0, 7], grey, { params: { radius: 1.5 } }); b.add('box', 'Back bumper', [5, 34, 5], [41.5, 0, 7], grey, { params: { radius: 1.5 } });
  b.add('text', 'Number plate', [16, 4, 1.5], [-44.2, 0, 7.5], dark, { params: { text: '3D 4 ME' }, rotation: [90, 0, -90] });
  const bits = ['Front bumper', 'Back bumper', 'Number plate'];
  for (const [y, s] of [[-12, 'near'], [12, 'far']] as const) { b.add('sphere', `Headlight, ${s}`, [5, 7, 7], [-41.5, y, 13], '#ffe08a', { finish: 'Glossy' }); b.add('box', `Tail light, ${s}`, [2, 7, 4], [42, y, 14], '#a3152a', { params: { radius: 0.8 } }); bits.push(`Headlight, ${s}`, `Tail light, ${s}`); }
  b.group('Lights and bumpers', bits);
  b.tip('Lower body', 'top', 'The body is one box with its edges rounded. Click it, press Ungroup, then click the box again and find "Edge radius" on the right.', [-31, 0, 0]);
  b.tip('Front wheel arch, near', 'front', 'This gap is a hole: a cylinder that cuts instead of adding. Click the body and press Ungroup to see all four, drawn with stripes.', [9, 1, 6]);
  b.tip('Front tyre, near', 'front', 'A tyre is a cylinder turned on its side. The rim is a five-point star pushed into it.');
  b.tip('Windows', 'left', 'The windows are a cone with only four sides and a flat top. Click them, press Ungroup, then change "Sides" and "Top width" to turn them back into a cone.');
  b.tip('Roof panel', 'top', 'Try it: ungroup the cabin, make the roof panel longer, and turn this into a van. Then select the pieces and press Group.');
}

function house(b: Builder) {
  const wall = '#e9d8b8', wood = '#8a5a34', white = '#f6f4ee', glass = '#8fcbe8';
  b.add('box', 'Lawn', [120, 100, 3], [0, 0, 0], '#5fa04e', { params: { radius: 6, edges: 'Upright only' } });
  const stones: string[] = []; [-46, -37, -28].forEach((y, i) => { const n = `Stepping stone ${i + 1}`; b.add('cylinder', n, [11, 7.5, 1.6], [i % 2 ? 1.5 : -1, y, 2.6], '#a9adb0', { params: { sides: 9 } }); stones.push(n); });
  b.group('Garden', ['Lawn', ...stones]);
  b.add('box', 'Wall block', [66, 46, 34], [0, 5, 2.5], wall, { texture: { pattern: 'Bricks', depth: 0.6, scale: 9, on: 'Sides' } });
  const cuts: string[] = [], fit: string[] = [];
  for (const [x, s] of [[-20, 'left'], [20, 'right']] as const) { const h = `Window hole, ${s}`; b.hole('box', h, [14, 6, 14], [x, -18, 15]); cuts.push(h); b.add('box', `Glass, ${s}`, [15, 2, 15], [x, -15.5, 14.5], glass, { finish: 'Glossy' }); b.add('box', `Upright bar, ${s}`, [1.6, 3, 15], [x, -16.5, 14.5], white); b.add('box', `Cross bar, ${s}`, [15, 3, 1.6], [x, -16.5, 21.2], white); b.add('box', `Window sill, ${s}`, [18, 4, 2], [x, -19, 13], white); fit.push(`Glass, ${s}`, `Upright bar, ${s}`, `Cross bar, ${s}`, `Window sill, ${s}`); }
  b.group('Walls', ['Wall block', ...cuts]); b.group('Windows', fit);
  b.add('box', 'Door panel', [12, 4, 17], [0, -19, 2.5], wood); b.add('arch', 'Door top', [12, 4, 6], [0, -19, 19.4], wood); b.add('sphere', 'Door knob', [2, 2, 2], [3.8, -21.3, 11], '#e2b33c', { finish: 'Metal' }); b.add('box', 'Doorstep', [18, 7, 2], [0, -21, 2.5], '#a9adb0');
  b.group('Front door', ['Door panel', 'Door top', 'Door knob', 'Doorstep']);
  b.add('roof', 'Roof', [80, 58, 26], [0, 5, 36], '#b5462f'); b.add('tube', 'Round window frame', [13, 13, 3], [0, -24.5, 40], white, { params: { wall: 1.6 }, rotation: [90, 0, 0] }); b.add('cylinder', 'Round window glass', [11, 11, 2], [0, -24, 41], glass, { rotation: [90, 0, 0], finish: 'Glossy' });
  b.add('box', 'Chimney', [10, 10, 26], [21, 14, 38], '#9c6b52'); b.add('tube', 'Chimney pot', [7, 7, 6], [21, 14, 63.5], '#c96f3b', { params: { wall: 1.4 } });
  b.group('Roof and chimney', ['Roof', 'Round window frame', 'Round window glass', 'Chimney', 'Chimney pot']);
  b.add('cylinder', 'Trunk', [6, 6, 16], [-47, -22, 2.5], wood); [[24, 22, 14], [19, 18, 25], [13, 15, 35]].forEach(([w, t, z], i) => b.add('cone', `Branches ${i + 1}`, [w, w, t], [-47, -22, z], '#2f7d4a'));
  b.group('Tree', ['Trunk', 'Branches 1', 'Branches 2', 'Branches 3']);
  const fence: string[] = []; for (let i = 0; i < 7; i++) { const n = `Fence post ${i + 1}`; b.add('box', n, [2.6, 2.6, 11], [14 + i * 6.5, -45, 2.5], white); b.add('pyramid', `Post tip ${i + 1}`, [2.6, 2.6, 2.6], [14 + i * 6.5, -45, 13.4], white); fence.push(n, `Post tip ${i + 1}`); }
  b.add('box', 'Fence rail', [41, 1.4, 2], [33.5, -45, 8], white); b.group('Fence', [...fence, 'Fence rail']);
  b.tip('Roof', 'top', 'The roof is one ready-made shape called Roof, resting on a plain box.');
  b.tip('Wall block', 'left', 'The bricks are "Surface bumps" on a box. They are real bumps, so they print. Click the walls and press Ungroup, then click the block to change them.');
  b.tip('Glass, left', 'front', 'Each window is a box-shaped hole with a thin blue box set inside it, and two thin boxes for the bars.');
  b.tip('Door top', 'front', 'A box with a Half round on top makes an arched door. The knob is a tiny sphere.');
  b.tip('Branches 1', 'left', 'A tree is a cylinder and three cones. Copy it: click it, press Ctrl+D, then drag the copy.');
  b.tip('Fence post 1', 'front', 'One post was made, then repeated. Press Ctrl+D, move the copy, and keep pressing Ctrl+D: every new copy takes the same step.');
}

function bridge(b: Builder) {
  const steel = '#3f6fa8', stone = '#a7a196', rope = '#dfe5ea', deckZ = 20, topZ = 70, lowZ = 29, tower = 48, end = 92;
  b.add('box', 'Water', [196, 64, 3], [0, 0, 0], '#4aa3c7', { texture: { pattern: 'Waves', depth: 0.8, scale: 16, on: 'Top' }, finish: 'Glossy' });
  const under: string[] = []; for (const [x, s] of [[-tower, 'left'], [tower, 'right']] as const) { b.add('cylinder', `Pier, ${s}`, [22, 40, 9], [x, 0, 1], stone, { params: { bevel: 1.5 } }); under.push(`Pier, ${s}`); } for (const [x, s] of [[-end, 'left'], [end, 'right']] as const) { b.add('box', `Anchor block, ${s}`, [12, 36, 26], [x, 0, 1], stone, { params: { radius: 1.5 } }); under.push(`Anchor block, ${s}`); }
  b.group('Water and piers', ['Water', ...under]);
  b.add('box', 'Deck', [184, 24, 4], [0, 0, deckZ - 2], '#5c6670'); b.add('box', 'Road', [184, 17, 1], [0, 0, deckZ + 1.6], '#2f363d'); const road = ['Deck', 'Road']; for (let i = 0; i < 10; i++) { b.add('box', `Road line ${i + 1}`, [9, 1, 1], [-81 + i * 18, 0, deckZ + 2], '#f3f0e4'); road.push(`Road line ${i + 1}`); }
  b.group('Road deck', road);
  for (const [x, s] of [[-tower, 'left'], [tower, 'right']] as const) {
    const t: string[] = []; for (const [y, k] of [[-13, 'near'], [13, 'far']] as const) { b.add('box', `Leg, ${s} ${k}`, [7, 5, topZ - 7], [x, y, 8], steel); b.add('pyramid', `Cap, ${s} ${k}`, [7, 5, 5], [x, y, topZ + 0.9], steel); t.push(`Leg, ${s} ${k}`, `Cap, ${s} ${k}`); }
    [13, 40, 60].forEach((z, i) => { b.add('box', `Cross beam ${i + 1}, ${s}`, [5, 24, 4], [x, 0, z], steel); t.push(`Cross beam ${i + 1}, ${s}`); }); b.group(`Tower, ${s}`, t);
  }
  // The main cable hangs in a curve between the towers and runs straight down to the anchor blocks.
  const height = (x: number) => (Math.abs(x) <= tower ? lowZ + (topZ - 3 - lowZ) * (x / tower) ** 2 : topZ - 3 - ((Math.abs(x) - tower) / (end - tower)) * (topZ - 3 - 25)), xs = [-end, -81.0, -70, -59, -tower]; for (let i = 1; i < 12; i++) xs.push(-tower + i * 8); xs.push(tower, 59, 70, 81, end);
  for (const [y, k] of [[-13, 'near'], [13, 'far']] as const) {
    const all: string[] = [];
    for (let i = 0; i + 1 < xs.length; i++) { const [x0, x1] = [xs[i], xs[i + 1]], [z0, z1] = [height(x0), height(x1)], run = Math.hypot(x1 - x0, z1 - z0), len = run + 1, a = Math.atan2(x1 - x0, z1 - z0), n = `Cable piece ${i + 1}, ${k}`; b.add('cylinder', n, [2.6, 2.6, len], [(x0 + x1) / 2, y, (z0 + z1) / 2 - (len * Math.abs(Math.cos(a)) + 2.6 * Math.sin(a)) / 2], rope, { params: { sides: 12 }, rotation: [0, (a * 180) / Math.PI, 0] }); all.push(n); }
    xs.forEach((x, i) => { if (Math.abs(x) === end || Math.abs(x) === tower) return; const n = `Hanger ${i}, ${k}`, z = deckZ + 0.5; b.add('cylinder', n, [1.4, 1.4, height(x) - z], [x, y < 0 ? y + 1.3 : y - 1.3, z], rope, { params: { sides: 10 } }); all.push(n); });
    b.group(`Cable, ${k} side`, all);
  }
  b.tip('Leg, left near', 'front', 'Each tower is two tall boxes, three short boxes across, and a pyramid on each leg.', [0, 0, 12]);
  b.tip('Cable piece 10, near', 'front', 'There is no curved shape here. The cable is a row of short, straight cylinders, each turned a little more than the last.');
  b.tip('Hanger 14, near', 'front', 'The hangers are thin cylinders. They carry the road up to the cable, and the cable passes that pull on to the towers and the anchor blocks.');
  b.tip('Road line 1', 'top', 'The road is one long box on another. The white lines are copies, all the same step apart. Ctrl+D makes copies.');
  b.tip('Water', 'front', 'The water is a flat box with the Waves pattern under "Surface bumps".');
  b.tip('Anchor block, right', 'top', 'Heavy blocks hold the cable ends. In 3D printing, thin parts like these cables need supports, or a bigger scale.');
}

function moon(b: Builder) {
  const grey = '#8f8d88';
  b.add('cylinder', 'The Moon', [120, 120, 10], [0, 22, 0], grey, { params: { sides: 160 }, finish: 'Matte' });
  b.nodes = b.nodes.map(n => (n.name === 'The Moon' && b.image ? { ...n, texture: { pattern: 'Picture', image: b.image, depth: 4, scale: 20, on: 'Top', fit: true } } : n));
  b.add('box', 'Ground', [80, 40, 8], [-22, -70, 0], grey, { params: { radius: 4, edges: 'Upright only' }, finish: 'Matte' });
  const parts = ['Ground'];
  for (const [n, x, y, d] of [['Big', -40, -70, 24], ['Middle', -10, -62, 15], ['Small', 5, -80, 8]] as const) { b.add('torus', `${n} crater rim`, [d + d * 0.24, d + d * 0.24, d * 0.24], [x, y, 8 - d * 0.12], grey, { finish: 'Matte' }); b.hole('sphere', `${n} crater hole`, [d, d, d * 0.5], [x, y, 8 - d * 0.23]); parts.push(`${n} crater rim`, `${n} crater hole`); }
  b.add('dome', 'Central peak', [6, 6, 3], [-40, -70, 1.5], grey, { finish: 'Matte' });
  b.group('Craters from simple shapes', parts); b.group('Craters with a peak', ['Craters from simple shapes', 'Central peak']);
  b.add('text', 'Label', [40, 11, 4], [45, -70, 0], '#3f6fa8', { params: { text: 'MOON' } });
  b.tip('The Moon', 'top', 'This is one flat cylinder. A height picture made from NASA measurements raises the bright parts and leaves the dark ones low. It is the side of the Moon we always see from Earth.');
  b.tip('Label', 'top', 'Try your own: add a cylinder, choose Picture under "Surface bumps", and pick any photo. Light parts come out high.');
  b.tip('Big crater rim', 'top', 'You can build a crater by hand too: a torus for the rim, and a squashed sphere as a hole. Ungroup it twice to see them.', [13, 0, 0]);
  b.tip('Central peak', 'top', 'Big craters often have a small hill in the middle. Here it is a dome, added after the hole was cut, so the hole does not cut it away.');
}

export const LESSONS: Lesson[] = [
  { id: 'car', name: 'Car', about: 'Round edges, wheels turned on their side, and holes that cut', light: 'Studio', build: car },
  { id: 'house', name: 'House', about: 'Stacking boxes, windows, brick bumps and quick copies', light: 'Sun', build: house },
  { id: 'bridge', name: 'Suspension bridge', about: 'Making a curve out of straight pieces', light: 'Sun', build: bridge },
  { id: 'moon', name: 'Face of the Moon', about: 'Turning a picture into real bumps, and building craters', light: 'Sun', build: moon },
];
/** The finished design. `image` is the id of the Moon's height picture, already loaded. */
export function buildLesson(l: Lesson, image?: string): { nodes: Node[]; notes: Note[] } { const b = new Builder(image); l.build(b); return { nodes: b.nodes, notes: b.notes() }; }
