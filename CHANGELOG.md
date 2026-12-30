# Changelog

What is new in each version. The newest is at the top.

## 1.9.1 (2026-12-30)

- **Learn folder** on the front page, with four ready-made designs to take apart: a car, a house, a suspension bridge and the face of the Moon. Opening one makes your own copy, with numbered tips that explain how each part was made.
- The Moon uses real heights measured by NASA's Lunar Reconnaissance Orbiter.

## 1.9.0 (2026-12-30)

- **Open in slicer:** one button sends the design, or just the selection, to Bambu Studio or OrcaSlicer on your computer. You check it, slice it and print from there.
- **Open design files:** a whole design now exports as `<name>.3d4me.json`, plain JSON that is laid out to be read. The format is described in `docs/FORMAT.md`, and anyone may use it. Backups use it too.
- Older `.3d4me` files and backups still open.
- A new test moves a grouped design to a fresh server, ungroups it, resizes one shape and groups it again.

## 1.8.1 (2026-12-27)

- Fixed: after many cuts, an export could contain loose crumbs far too small to print. Slicers reported them as non-manifold edges or reversed faces. They are now left out.
- Exporting an STL, and the print check, now warn when shapes touch only along an edge.

## 1.8.0 (2026-12-27)

- **Mark up:** press `N`, circle part of a design or click a spot, and type what should change there. Marks are numbered, saved with the design, and stay on their part when it moves.
- **Claude can read marks:** what you asked, which object and which piece inside a group, and the exact position. It can look from where you drew, and tick a mark off with a note about what it did.
- **Copy for Claude** in the Marks panel copies the guide and your marks in one go.

## 1.7.0 (2026-12-26)

- **Folders** for designs. Drag designs in, or use *Move to folder…*. Share a folder to share everything in it.
- Deleting a folder asks what to do with its designs: keep them in the main list, or move them to the trash.
- **Tags** for designs, with one-click filters. Each person has their own tags, even on shared designs.
- Search on the front page also looks inside folders and at tags.
- Backups remember folders and tags.
- Assistants can sort designs with `file()`.

## 1.6.1 (2026-12-25)

- Fixed: Align could get stuck on after clicking empty space. It now turns off when fewer than two shapes are selected.

## 1.6.0 (2026-12-25)

- **Copy guide for Claude:** paste it into a new chat and Claude knows every shape and command from the start.
- Assistants that can run page scripts can call `await window.app3d4me.start()` on any page, and can list, open and create designs.

## 1.5.0 (2026-12-23)

- Möbius strip shape.
- Ten more fonts for text.
- The license now allows commercial design work. The app itself still may not be sold.
- First ready-made Docker image.

## 1.4.0 (2026-12-23)

- Inside fillet: fills the corner between two faces to make a joint stronger.

## 1.3.0 (2026-12-23)

- Fillet and chamfer cutters that fit the edges you click.

## 1.2.1 (2026-12-23)

- The page no longer pauses for long while mushrooms and long text change.

## 1.2.0 (2026-12-23)

- Heavy cuts run in the background, with a progress box and a Cancel button.
- Open tabs offer a refresh when the server has a newer version.
- Better touch control, clearer export labels and other fixes from testing.

## 1.1.0 (2026-12-23)

- Organic shapes: Voronoi, Delaunay, honeycomb, French curves and mushroom gills.
- NPT, BSPT, BSPP and metric threads, male and female.

## 1.0.0 (2026-12-23)

- First numbered version: shapes, holes and groups, STL, OBJ, 3MF and SVG files, printable surface bumps, people and sharing, and text commands for assistants.
