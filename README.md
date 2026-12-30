# 3D_4_Me

Simple 3D design in your browser, running on your own server. Drag in shapes, turn some into holes, group them, and export an STL for your printer. No cloud, no accounts, and it works without an internet connection.

![The editor with a filleted post mount, a Voronoi vase, a mushroom, pipe threads and a knurled knob](docs/editor.png)

**Contents:** [Shapes](#shapes) · [Editing](#editing) · [Marks](#marks) · [Fillets and chamfers](#fillets-and-chamfers) · [Surfaces, looks and light](#surfaces-looks-and-light) · [Files](#files) · [People and sharing](#people-and-sharing) · [Claude and other assistants](#claude-and-other-assistants) · [Shortcuts](#shortcuts) · [Run it](#run-it) · [HTTPS](#https) · [Development](#development) · [License](#license)

## Shapes

Every shape has its own settings, and can be a solid or a hole.

| Group | What is in it |
|---|---|
| Everyday | Box (with rounded edges), cylinder, sphere, cone, pyramid, wedge, roof, dome, half round, tube, torus, Möbius strip, polygon, star, heart, gear, bullet, twist, and text in 16 fonts |
| Organic | Voronoi, Delaunay, honeycomb, French curve, mushroom gills |
| Edges | Fillet cutter, chamfer cutter, inside fillet |
| Threads | Male thread, female thread |
| Your own | **Draw** an outline by hand, **Import** a file, or keep any object in **My parts** to use again |

**Organic nets** come as flat or round panels, tubes and balls, with settings for the cells, the wall between them and how rounded the corners are. *Variation* gives a new random pattern. Delaunay can also make a low-poly landscape. To give your own shape a pattern, put a panel over it, select both and press **Overlap**.

![Voronoi, Delaunay and honeycomb panels, tubes and balls](docs/organic.png)

**Threads** come in NPT, BSPT and BSPP (G) from 1/16 to 2 inch, and metric. Make a male thread with a hex grip, a female fitting, or a *Hole cutter* that puts the thread into your own part. The print gap is adjustable, so print a short test pair first. Printed threads are for light duty and prototypes: do not use them for gas, pressure or anything safety critical.

![Male and female NPT, BSPT, BSPP and metric threads](docs/threads.png)

## Learn by taking things apart

New to this? Open the **Learn** folder on the front page. It has four finished designs: a car, a house, a suspension bridge and the face of the Moon. Opening one makes your own copy, with numbered tips on the parts. Click a part, press **Ungroup**, and see the simple shapes it is made of.

![A house made of simple shapes, with numbered tips that explain each part](docs/learn.png)

## Editing

- **Move, resize and turn** with handles, or type exact values. Sizes accept `25.4`, `1in` and `20+2.5`
- **Group** to join solids and cut holes. **Overlap** keeps only the shared part. Ungroup at any time to change the pieces
- **Align, mirror, duplicate and repeat, drop to the plane, measure**, and snap to a grid
- **Workplane:** put the plane on any face and build from there
- **Undo and redo**, lock and hide, millimetres or inches, light or dark, touch screens too
- **Heavy cuts run in the background**, with a progress box and a Cancel button

## Marks

Press **Mark up** (`N`), draw a loop around part of a design or click a spot, and type what should change. Each mark gets a number and stays on its part when the part moves. Use them as reminders, for someone you share the design with, or for [Claude](#claude-and-other-assistants): it reads what you asked, which piece you circled and where that is in millimetres, and ticks the mark off when it is done. Marks are never exported or printed.

![Two marks on a bracket: a circled hole and a point on a post](docs/marks.png)

## Fillets and chamfers

1. Drop in a **Fillet cutter** (round), a **Chamfer cutter** (slanted) or an **Inside fillet**, and set its size.
2. Press **Put on an edge…** and click the edges you want. Click an edge again to take the cutter off.
3. Press **Done**, then **Group**.

The cutters round or bevel outside edges: straight edges, round edges, the edge of a hole, a whole box top, and corners. The inside fillet does the opposite. It adds material where two faces meet, which makes the joint stronger: along a wall, around a post or box, around the floor of a pocket, or in a corner. Round edges have to be true circles; ovals are not supported yet.

![Left: fillets and chamfers cut into a block. Right: inside fillets under a wall and around a post](docs/edges.png)

## Surfaces, looks and light

- **Surface bumps that print:** ridges, rings, knurl, dots, waves, bricks, honeycomb, weave, wood and stone, or your own picture as a height map. They can be raised or carved, and they are real geometry, so they are in the STL. For a 0.4 mm nozzle, use a repeat of 2 mm or more and a depth of 0.4 mm or more
- **Looks:** plastic, matte, glossy, metal or glass
- **Light:** soft, sun or studio, the last two with shadows

Looks and light are for the screen only.

![Knurl and brick bumps, and five looks in studio light](docs/surfaces.png)

## Files

| | Formats |
|---|---|
| Import | STL, OBJ, 3MF, SVG, 3D_4_Me designs (`.3d4me.json`) and backups |
| Export | STL, 3MF with colours, OBJ, SVG of the bottom outline (for laser cutting), and the whole design as `.3d4me.json` |

Small faults in imported meshes are repaired. Imported parts can be cut and grouped like any other shape. With objects selected, a model export contains only the selection, and the menu says so.

**Open in slicer** sends the design, or just the selection, to Bambu Studio or OrcaSlicer on your computer as a 3MF. Check it, slice it and print from there: the slicer already knows your printer. The slicer must be installed on the device you are using and able to reach this server. It downloads the file through a private link that stops working after ten minutes. Bambu Studio asks first, because your server is not on its own list of sites. With any other slicer, use **Export** and open the file.

**Your designs are not locked in.** A `.3d4me.json` file is plain JSON in an [open, documented format](docs/FORMAT.md). It keeps every shape, hole and group, so you can load it into a fresh install, ungroup it and resize one shape. An automated test does exactly that. **Download backup** on the front page saves all your designs this way.

**Bringing in work from other tools:** export it there as STL (or OBJ/3MF) and drop the files onto the front page. Each becomes a design. Imported models are meshes, so the original separate shapes and settings are not recovered.

Designs save themselves as you work. There are earlier versions to go back to, a trash, and a warning when two tabs edit the same design.

## People and sharing

Pick your name on the first page to get your own designs, parts and trash. **Share…** lets other people work on the same project, and **Send a copy to…** gives someone a separate one. Take turns on a shared project: changes by others show up within seconds, but it is not live editing by several people at once.

**Folders** keep projects together. Drag a design onto a folder, or use *Move to folder…*. Share a folder and everything in it is shared, including designs you add later. When you delete a folder, you choose whether its designs go back to your main list or to the trash.

**Tags** cut across folders. Click tags on the front page to show only matching designs. Each person has their own tags, even on a shared design.

![Designs, a folder and tags on the front page](docs/folders.png)

People are there to keep things tidy, not private: anyone who can open the page can pick any name.

![Choosing who is designing](docs/people.png)

## Claude and other assistants

An assistant that can use your browser can build with exact text commands and read real measurements back, through the **Commands** panel (`K`) or from the page with `window.app3d4me`:

```json
[
  {"do": "add", "shape": "box", "name": "Plate", "size": [60, 40, 6]},
  {"do": "add", "shape": "cylinder", "name": "Hole", "size": [5, 5, 8], "at": [0, 0, -1], "hole": true},
  {"do": "group", "targets": "all", "name": "Mounting plate"}
]
```

For a fast start, press **Copy guide for Claude** and paste it into a new chat. Assistants that can run page scripts can also call `await window.app3d4me.start()` on any page to get the guide and the open design in one go.

To point at something instead of describing it, [mark it](#marks) and press **Copy for Claude**. In a chat that already has the guide, just say "do my marks".

See [Using 3D_4_Me with Claude or another browser assistant](docs/ASSISTANTS.md).

![The Commands panel beside a drilled post mount](docs/commands.png)

## Shortcuts

| Key | Does | Key | Does |
|---|---|---|---|
| Left drag | Move, or box-select | `H` / `S` | Hole / solid |
| Right drag | Turn the view | `Ctrl+G` | Group (`Shift`: ungroup) |
| Middle drag | Slide the view | `Ctrl+D` | Duplicate and repeat |
| Wheel | Zoom | `D` | Drop to the plane |
| `Shift`+click | Add to the selection | `L` / `M` | Align / mirror |
| `Alt`+drag | Drag out a copy | `W` / `R` | Workplane / measure |
| Arrows | Nudge (`Shift`: ten steps) | `F` / `O` | Zoom to fit / perspective or flat |
| `Ctrl+↑` `Ctrl+↓` | Raise or lower | `Ctrl+L` / `Ctrl+H` | Lock / hide |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo | `K` / `N` | Commands / mark up |

It does not do circuits, code blocks or simulations.

## Run it

With Docker, using the ready-made image (Intel/AMD and 64-bit ARM, such as a Raspberry Pi 4 or 5):

```sh
docker run -d --name 3d4me --restart unless-stopped --init -p 8340:8340 -v 3d4me-data:/data ghcr.io/jzalmanowitz/3d_4_me:latest
```

Open `http://your-server:8340`. To put one password in front of the whole site, add `-e APP_PASSWORD=choose-something` before the image name.

**Updating:** designs stay in the `3d4me-data` volume.

```sh
docker pull ghcr.io/jzalmanowitz/3d_4_me:latest
docker rm -f 3d4me
```

Then run the first command again. The version is at the bottom of every page, and tabs that are still open offer a refresh.

**Hearing about new versions:** on the [GitHub page](https://github.com/jzalmanowitz/3D_4_Me), choose **Watch → Custom → Releases**, and GitHub will notify you. The [changelog](CHANGELOG.md) lists what is new. The app itself never contacts the internet to check.

**Building it yourself:** this uses `compose.yml`, which also locks the container down further. It keeps designs in its own volume, separate from the one above. For a password, put `APP_PASSWORD=choose-something` in a `.env` file. To update, run `git pull` and the last line again.

```sh
git clone https://github.com/jzalmanowitz/3D_4_Me.git
cd 3D_4_Me
docker compose up -d --build
```

**Without Docker:** in the same folder, use Node 20.19 or newer: `npm ci && npm run build && npm start`.

| Setting | Default | Meaning |
|---|---|---|
| `APP_PASSWORD` | empty | Password for the page. Empty means no sign-in |
| `PORT` | `8340` | Port to listen on |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where designs are kept |
| `MAX_DESIGN_MB` | `200` | Largest design that can be saved |

**Backups:** copy the data folder, or use *More → Download backup of these designs* for one person's work. Designs are ordinary JSON files.

## HTTPS

The app speaks plain HTTP, so some browsers warn about or block STL downloads from it. The files are fine, and you can choose **Keep** in the browser's download list. To stop the warnings, put HTTPS in front of the app. On the computer that runs it, `http://localhost:8340` normally works without a warning.

| Way | What it needs |
|---|---|
| [Tailscale](https://tailscale.com/kb/1312/serve) | A Tailscale account, and Tailscale on each device. No domain needed |
| Your own domain | A domain, and a reverse proxy such as Caddy or Nginx Proxy Manager |
| Caddy's own certificate | Caddy, and its root certificate installed on each device |

**Tailscale:** turn on HTTPS certificates in its admin console, then run this on the server. It prints an `https://` address that only your own devices can open.

```sh
tailscale serve --bg 8340
```

**Your own domain, with Caddy:** a DNS check proves that the domain is yours, so no port has to be open to the internet. Caddy needs the [plugin for your DNS provider](https://caddyserver.com/docs/automatic-https#dns-challenge). Then point the name at your server in your home DNS. Nginx Proxy Manager can do the same from its web page.

```
3d.example.com {
	tls {
		dns <provider> {env.DNS_TOKEN}
	}
	reverse_proxy your-server:8340
}
```

**Caddy's own certificate:** use `tls internal` in place of the `tls { … }` block, then install Caddy's root certificate on every device.

**With plain nginx:** set `client_max_body_size 200m;`, because its 1 MB default stops larger designs from saving, and pass on `X-Forwarded-Proto`.

If the app can be reached from outside your home network, always set `APP_PASSWORD` as well. Without it, anyone who finds the page can change your designs.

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

Built on [Manifold](https://github.com/elalish/manifold), [three.js](https://threejs.org), [opentype.js](https://opentype.js.org) and [fflate](https://github.com/101arrowz/fflate), with fonts under the Open Font License. The Moon lesson uses height data from NASA's [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720), by NASA's Scientific Visualization Studio; NASA does not endorse this project. Licences are in [licenses.txt](public/licenses.txt). 3D_4_Me is an independent project, not connected to any other 3D design product.

## License

**What you make is yours.** Design with it, print it and sell your work, as a person or a business.

**The app itself is not for sale.** You can use it, change it and share it for free, but nobody may sell it, charge for access or hosting, put ads in it, or build it into a paid product.

The full terms are [PolyForm Noncommercial 1.0.0 with an additional permission](LICENSE) for commercial design work. The libraries and fonts it is built on keep their own licenses, listed in [licenses.txt](public/licenses.txt).
