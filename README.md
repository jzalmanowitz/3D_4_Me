# 3D_4_Me

Simple 3D design in your browser, running on your own server. Drag in shapes, turn some into holes, group them, and export an STL for your printer. No cloud, no passwords to remember, and it works without an internet connection.

![Editor](docs/editor.png)

## What it does

- **Shapes:** 18 everyday solids including text, gears, stars and rounded boxes, plus freehand outlines
- **Organic shapes:** Voronoi, Delaunay and honeycomb nets as panels, discs, tubes and balls; low-poly terrain; French curves; mushrooms with real gills
- **Threads:** male, female, and a cutter that puts a threaded hole in your own part. NPT, BSPT, BSPP (G) and metric at true size, with an adjustable print gap
- **Fillets and chamfers:** cutters that round or bevel an edge. Set the size, click the edges you want, and group. They fit straight edges, cylinder rims, holes, a whole box top and corners. An inside fillet fills the corner where a wall or post meets a plate, for a stronger joint
- **Holes and groups:** cut, join or keep only the overlap; ungroup at any time to change the parts
- **Exact control:** drag handles or type sizes (`25.4`, `1in`, `20+2.5`), with snapping, align, mirror, measure, and a workplane you can place on any face
- **Surface bumps that print:** knurl, bricks, wood, honeycomb and more, or your own picture as a height map. They are real geometry, so they are in the STL
- **Looks and light:** plastic, matte, glossy, metal or glass, with soft, sun or studio light (screen only)
- **Files:** import STL, OBJ, 3MF and SVG; export STL, 3MF with colours, OBJ and SVG. Small faults in imported meshes are repaired, and imported parts can be cut and grouped like any other
- **Stays responsive:** heavy cuts run in the background with a progress box and a Cancel button
- **Safe storage:** autosave, undo, earlier versions, trash, one-click backup, and a warning when two tabs edit the same design
- **A place for everyone:** pick your name to get your own designs and parts. Share a project so several people work on the same one, or send someone a copy
- **Assistant friendly:** [exact text commands](docs/ASSISTANTS.md) that Claude and other browser assistants can use

It does not do circuits, code blocks, simulations, or live editing by several people at once. People are there to keep things tidy, not private: anyone who can open the page can pick any name.

![Surface bumps, looks and studio light](docs/surfaces.png)

![Organic nets](docs/organic.png)

![Fillets and chamfers](docs/edges.png)

Printed threads are for light duty and prototypes. Do not use them for gas, pressure or anything safety critical.

## Run it

With Docker:

```sh
docker compose up -d --build
```

Open `http://your-server:8340`. To put one password in front of the whole site, add `APP_PASSWORD=choose-something` to a `.env` file first. Without Docker, use Node 20.19 or newer: `npm ci && npm run build && npm start`.

| Setting | Default | Meaning |
|---|---|---|
| `APP_PASSWORD` | empty | Password for the page. Empty means no sign-in |
| `PORT` | `8340` | Port to listen on |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where designs are kept |
| `MAX_DESIGN_MB` | `200` | Largest design that can be saved |

The server speaks plain HTTP. If it can be reached from outside your home network, set a password and put it behind a reverse proxy with HTTPS that sends `X-Forwarded-Proto`.

**Backups:** copy the data folder, or use *More → Download backup of these designs* for one person's work. Designs are ordinary JSON files.

**Bringing in work from other tools:** export it there as STL (or OBJ/3MF) and drop the files onto the front page. Each becomes a design. Imported models are meshes, so the original separate shapes and settings are not recovered.

## Development

```sh
npm ci
npm run dev:server   # API on 8340
npm run dev          # page with live reload
npm test             # geometry, file formats, commands, server
npm run build && npm i --no-save playwright && npm run e2e build   # browser tests, one scenario at a time
```

`src/core` has the geometry, file formats and commands and runs without a browser. `src/ui` is the page. `server` is a single file with no dependencies.

## Credits

Built on [Manifold](https://github.com/elalish/manifold), [three.js](https://threejs.org), [opentype.js](https://opentype.js.org) and [fflate](https://github.com/101arrowz/fflate), with fonts under the Open Font License. Licences are in [licenses.txt](public/licenses.txt). 3D_4_Me is an independent project, not connected to any other 3D design product.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Use it, change it and share it for free for any noncommercial purpose. Selling it, or using it commercially, is not allowed. The libraries and fonts it is built on keep their own licenses, listed in `public/licenses.txt`.
