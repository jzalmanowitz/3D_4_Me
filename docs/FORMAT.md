# The design file format

A design exported from 3D_4_Me is a file named `<name>.3d4me.json`. It is plain JSON (UTF-8), so any text editor or program can read it. It keeps every shape, hole and group with its own settings, so an imported design can still be ungrouped and changed.

The format is open. Anyone may write software that reads or writes it, for any purpose. The [license](../LICENSE) covers the 3D_4_Me app, not this format or your designs.

## Example

A 40 × 20 × 5 mm plate with a 10 mm hole through it:

```json
{
  "format": "3d4me",
  "version": 1,
  "settings": { "snap": 1, "planeW": 200, "planeD": 200, "units": "mm" },
  "nodes": [
    {
      "id": "a1", "name": "Plate with hole", "kind": "group",
      "pos": [0, 0, 2.5], "quat": [0, 0, 0, 1], "size": [40, 20, 5], "baseSize": [40, 20, 5],
      "color": "#e2574c", "hole": false, "params": {}, "op": "union",
      "children": [
        { "id": "a2", "name": "Plate", "kind": "box", "pos": [0, 0, 0], "quat": [0, 0, 0, 1], "size": [40, 20, 5], "color": "#e2574c", "hole": false, "params": {} },
        { "id": "a3", "name": "Bore", "kind": "cylinder", "pos": [0, 0, 0], "quat": [0, 0, 0, 1], "size": [10, 10, 20], "color": "#e2574c", "hole": true, "params": {} }
      ]
    }
  ],
  "meshes": {}
}
```

## The file

| Field | Meaning |
|---|---|
| `format` | Always `"3d4me"` |
| `version` | `1`. A higher number means the file needs a newer 3D_4_Me |
| `settings` | Grid snap, workplane size, display units (`mm` or `in`) and light. Missing ones get defaults |
| `nodes` | The objects, in order |
| `meshes` | Imported models, by id |
| `images` | Pictures used as surface bumps, by id. Optional |
| `notes` | Marks people drew on the design. Optional, safe to ignore |

Lengths are always millimetres, whatever `units` says. Z is up.

## An object

| Field | Meaning |
|---|---|
| `id` | Any text that is unique in the file |
| `name`, `color` | Color is `#rrggbb` |
| `kind` | A shape such as `box` or `cylinder`, or `group`, or `mesh`. In the app, **Commands → Help** lists the shapes and their settings |
| `size` | Full width, depth and height. The shape is centred on its own origin |
| `flip` | `true` mirrors it left to right (X). Applied before turning |
| `quat` | How it is turned: a unit quaternion `[x, y, z, w]` |
| `pos` | Where its centre is. Inside a group, this is measured from the group's centre |
| `hole` | `true` cuts instead of adding, once grouped |
| `params` | Settings for that kind of shape. Missing ones get defaults |
| `texture`, `finish` | Surface bumps, and the on-screen look. Optional |
| `locked`, `hidden` | Optional |

A **group** also has `children` (objects), `op` (`union`, or `intersect` to keep only the overlap), `baseSize` (its size when it was made; `size` ÷ `baseSize` is how far it has been stretched) and `multicolor`.

A **mesh** also has `mesh`, an id in `meshes`.

## Meshes and pictures

Both are base64 of raw little-endian data.

- **Mesh:** `v` holds 32-bit floats, three per corner (x, y, z), centred on the origin. `t` holds unsigned 32-bit integers, three corner numbers per triangle.
- **Picture:** `w` and `h` in pixels, and `px` with one byte of brightness per pixel, row by row.

## Backups

**Download backup** makes a zip with one design file each, in folders as on the front page, plus `library.json`, which records each design's folder and tags.

Files made before version 1.9 end in `.3d4me`. They hold the same JSON and still open.
