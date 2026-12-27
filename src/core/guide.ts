import { HELP } from './commands';
import { SHAPES } from './shapes';

const line = (s: (typeof SHAPES)[number]) => `${s.kind} ${s.size.join('x')}${s.params.length ? ': ' : ''}${s.params.map(p => `${p.key} ${p.options ? p.options.map(o => (o === p.def ? `*${o}` : o)).join(' | ') : p.type === 'text' ? '"text"' : `${p.min}..${p.max} (${p.def})`}`).join('; ')}`;
const rows = (o: Record<string, unknown>) => Object.values(o).map(v => JSON.stringify(v)).join('\n');

/** Everything an assistant needs to start building, in one short read. Made from the same lists the app uses, so it cannot go out of date. */
export const guide = () => `3D_4_Me: a 3D design app for 3D printing. This page is a live canvas. The person sees every change at once, and work saves itself.

HOW TO BUILD
Run JavaScript in this page. Everything is on window.app3d4me:
  start()                      this guide, plus where you are and what is on the canvas
  await create("Name")         new empty design, opened. await open("Name or id") opens one. designs() lists them
  await file("Name", {folder: "Drone", tags: ["to print"]})   sort a design. Makes the folder if needed; folder: null takes it out; tags replaces the list
  await runAsync([commands])   build. Returns {ok, results} with real sizes, or {ok: false, error} and nothing is changed
  state()                      every object with exact size, position and volume
  check()                      problems to fix before printing
  view("corner")               turn and fit the camera before a screenshot: front, back, left, right, top, under, corner
  undo(), redo(), await save()
MARKS: the person can circle or point at something and say what to change. Open marks are in state().marks: "at" and "circled" are mm, "pieces" are the parts of a group under the mark. "This", "here" or "mark 2" means a mark.
  view("mark 2")               look from where they drew it, then take a screenshot
  markDone(2, "what you did")  tick it off, after checking the result
On the "Who's designing?" page, first ask which person to use, then: await person("Name").
If you cannot run JavaScript, press K in a design for the Commands panel, type the same JSON and press Run.
There is no need to work the geometry out in another tool first: build it here, then use state(), measure and a screenshot to check it.

UNITS
${HELP.about}
target: ${HELP.target}
at: ${HELP.at}

COMMANDS (examples; send several in one list)
${rows(HELP.commands)}

SHAPES (kind, starting size, then params; * or brackets mark the default)
${SHAPES.map(line).join('\n')}

BUMPS THAT PRINT
${JSON.stringify(HELP.texture.example)}
patterns: ${HELP.texture.patterns.join(', ')}. on: ${HELP.texture.on.join(', ')}. ${HELP.texture.tip}

GOOD TO KNOW
${HELP.tips.map(t => `- ${t}`).join('\n')}
- Raised or cut lettering: add text, set its size, let it sink 0.5 mm into the part (or make it a hole), then group.
- Parts that move against each other must stay separate objects with a gap, often 0.3 to 0.5 mm. measure with "other" gives the gap.
- finish and light change only the screen. The person exports the STL with the Export button.
`;
