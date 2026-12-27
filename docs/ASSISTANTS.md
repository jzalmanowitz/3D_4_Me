# Using 3D_4_Me with Claude or another browser assistant

Open a design in the browser the assistant can control, then ask for what you want, for example: *"In the 3D_4_Me tab, make a 60 × 40 mm mounting plate with four 5 mm screw holes. Use the Commands panel."*

**Quickest start:** press **Copy guide for Claude** (on the front pages, in the Commands panel, or under *More*) and paste it into a new chat, then add what you want. Without it, an assistant that can run JavaScript gets the same guide, the open design and its objects from one call: `await window.app3d4me.start()`. That works on every page.

There are two equal ways in. Neither adds anything to the server: commands act on the design open in that tab.

- **Commands panel** (toolbar, or press `K`): type JSON, press **Run**, read the result. Works for assistants that can only click, type and read.
- **Page script**: `window.app3d4me`, for assistants that can run JavaScript in the page.

| Script call | What it does |
|---|---|
| `await start()` | A short guide to everything, where you are, and what is on the canvas. Works on any page |
| `await person('Name')` | Choose who is designing |
| `designs()`, `await open('Name')`, `await create('Name')` | List, open or start a design |
| `await file('Name', {folder: 'Drone', tags: ['to print']})` | Put a design in a folder (made if needed, `null` takes it out) and set your tags on it |
| `help()` | Every command, shape and setting, with examples |
| `state()` | Objects with exact size, position, rotation and volume |
| `run(command or list)` | Returns `{ok, results}` or `{ok: false, error}` |
| `await runAsync(command or list)` | The same, but heavy cuts run in the background and can be cancelled. Prefer it when grouping many holes |
| `marks()` | What the person circled or pointed at, and what they want there. Open marks are also in `state()` |
| `view('mark 2')` | Look at mark 2 from where it was drawn |
| `markDone(2, 'what you did')` | Tick a mark off and leave a short answer |
| `check()` | Loose holes, objects below, above or completely off the plane, triangle count |
| `screen([x, y, z])` | Where that point is on the page, in pixels, for clicking on it |
| `view('corner')` | Turn the camera and zoom to fit before a screenshot |
| `undo()`, `redo()`, `save()` | As named |

## Rules worth knowing

- Lengths are millimetres, angles are degrees, Z is up.
- `at` is `[centre x, centre y, lowest z]`.
- A list of commands is all-or-nothing and is one undo step.
- `texture` adds bumps that print, for example `{"pattern": "Knurl", "scale": 4, "depth": 0.8, "on": "Sides"}`. `finish` changes only the look on screen.
- In the Commands panel, heavy work shows `Working…` first. Read the result once that is gone.
- To round or bevel an edge: `{"do":"edge","target":"Base","near":[20,0,10],"cut":"fillet","size":2}` adds a cutter that fits the edge nearest to `near`. `cut` is `fillet` or `chamfer`. Full circles are recognised. `"form":"Top of a box"` does all four sides of a face, `"form":"Corner"` finishes a corner. Then group the cutters with the part. `"cut":"inside"` fills an inside corner instead, also between parts that only touch; `"form":"Around a box"` does all sides of a box.
- Without page script, press **List objects** in the Commands panel to read the marks, and tick **Done** in the Marks panel (`N`).
- `"all"` or `"*"` means every object. If an object is itself called "all", use its id.
- A hole cuts only after it is grouped with a solid. Let it poke out 1 mm past each surface.

```json
[
  {"do": "add", "shape": "box", "name": "Plate", "size": [60, 40, 6]},
  {"do": "add", "shape": "cylinder", "name": "Screw", "size": [5, 5, 8], "at": [-22, 0, -1], "hole": true},
  {"do": "copy", "target": "Screw", "by": [44, 0, 0]},
  {"do": "group", "targets": "all", "name": "Mounting plate"}
]
```
