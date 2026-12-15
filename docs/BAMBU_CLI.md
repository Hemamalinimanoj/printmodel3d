# PrintQuick slice server (real Bambu Studio time + grams)

The website sends the STL here; this server slices it with **Bambu Studio's own CLI** using YOUR printer/process/filament
profiles, and returns the slicer's print time and filament weight. Same engine = same numbers as the Bambu Studio app.

## 1. Install (Linux server / VPS, or your own PC)
1. Install Node.js 18+ and Bambu Studio (Linux AppImage, or Windows/Mac install). On a headless Linux server use `xvfb`:
   `sudo apt install xvfb` and make a wrapper script `bambu.sh`:  `#!/bin/sh\nexec xvfb-run -a /path/Bambu_Studio.AppImage --appimage-extract-and-run "$@"`  (chmod +x)
2. `cd slice-server && npm install`

## 2. Export YOUR profiles from Bambu Studio  →  put them in `profiles/`
In Bambu Studio choose the exact printer, the Standard process and the filament you really print with, then
**File → Export → Export Preset Bundle** (or the Export icon next to each preset) and save as JSON:
- `profiles/printer.json`   (machine preset, e.g. Bambu Lab P1S 0.4 nozzle)
- `profiles/process.json`   (e.g. 0.20mm Standard @BBL P1S)  – the server only overrides layer height + infill
- `profiles/filament_PLA.json`, `filament_PETG.json`, `filament_ABS.json`, `filament_TPU.json` (only the ones you sell)
(Use the same presets you used for the Twisted Vase test, so results match.)

## 3. Run
`BAMBU_BIN=/path/to/bambu.sh ALLOW_ORIGIN=https://yoursite.com npm start`
Test: `curl -F file=@Twisted_Vase_Basic.stl -F layer=0.20 -F infill=20 -F mat=PLA http://localhost:3000/slice`
→ should print `{"ok":true,"secs":20100,...}` (5h35m) = same as the app.
Keep it running with pm2 / systemd, and put HTTPS (nginx / Cloudflare) in front.

## 4. Connect the website
In `index.html` set `var SLICE_ENDPOINT = "https://your-server/slice";`
If the server is down, the site falls back to the built-in estimate automatically.

Note: the CLI flags can differ between Bambu Studio versions. If the curl test fails, run the command shown in the server log by hand and adjust `args` in server.js (OrcaSlicer's CLI is nearly identical if you prefer it).
