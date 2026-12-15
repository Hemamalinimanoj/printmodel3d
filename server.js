/* PrintQuick slice server: runs the REAL Bambu Studio slicer (CLI) and returns its own print time + filament grams.
   POST /slice  (multipart: file=STL/OBJ/3MF, layer=0.20, infill=20, mat=PLA|PETG|ABS|TPU)
   -> { ok:true, secs, grams, source:"slice_info"|"gcode" }                                              */
const express = require("express"), multer = require("multer"), cors = require("cors");
const fs = require("fs"), os = require("os"), path = require("path"), { execFile } = require("child_process");
const AdmZip = require("adm-zip");

const PORT = process.env.PORT || 3000;
const BIN = process.env.BAMBU_BIN || "bambu-studio";            // or full path / "xvfb-run -a bambu-studio" wrapper script
const PDIR = process.env.PROFILE_DIR || path.join(__dirname, "profiles");
const TIMEOUT = (+process.env.SLICE_TIMEOUT || 240) * 1000;
const ORIGIN = process.env.ALLOW_ORIGIN || "*";                 // set to your website, e.g. https://printquick.in

// ---- Superslice cloud slicer (https://superslice.co). If SUPERSLICE_API_KEY is set, slicing goes to their API
// instead of the local Bambu Studio CLI. Same /slice request + response as before, so index.html needs no change.
const SS_KEY = process.env.SUPERSLICE_API_KEY || "";
const SS_URL = (process.env.SUPERSLICE_URL || "https://api.superslice.co") + "/v1";
const SS_SLICER = process.env.SUPERSLICE_SLICER || "bambu-studio";
const SS_PLATE = process.env.SUPERSLICE_PLATE || "Textured PEI Plate";
const SS_PRINTER = process.env.SUPERSLICE_PRINTER || "Bambu Lab P1S 0.4 nozzle";
const SS_PROCESS = process.env.SUPERSLICE_PROCESS || "0.20mm Standard @BBL X1C";
const SS_FILAMENT = {   // preset names must match GET /v1/engines/{release}/filaments exactly
  PLA:  process.env.SS_FIL_PLA  || "Bambu PLA Basic @BBL P1S 0.4 nozzle",
  PETG: process.env.SS_FIL_PETG || "Bambu PETG Basic @BBL X1C",
  ABS:  process.env.SS_FIL_ABS  || "Bambu ABS @BBL P1S 0.4 nozzle",
  TPU:  process.env.SS_FIL_TPU  || "Bambu TPU 95A @BBL P1S 0.4 nozzle"
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function supersliceSlice(filePath, origName, layer, infill, mat) {
  const crypto = require("crypto");
  const buf = fs.readFileSync(filePath);
  const reqBody = {
    slicer: SS_SLICER, printer: SS_PRINTER, process: SS_PROCESS, filament: SS_FILAMENT[mat], plate_type: SS_PLATE,
    overrides: { layer_height: String(layer), sparse_infill_density: infill + "%" }
  };
  const idem = crypto.createHash("sha256").update(buf).update(JSON.stringify(reqBody)).digest("hex").slice(0, 48);
  const fd = new FormData();
  fd.append("file", new Blob([buf]), origName);
  fd.append("request", JSON.stringify(reqBody));
  const H = { Authorization: "Bearer " + SS_KEY };
  let r = await fetch(SS_URL + "/slices", { method: "POST", headers: Object.assign({ "Idempotency-Key": idem }, H), body: fd });
  let j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Superslice " + r.status + " " + JSON.stringify(j.error || j).slice(0, 300));
  const deadline = Date.now() + TIMEOUT;
  while (j.status !== "succeeded" && j.status !== "failed") {
    if (Date.now() > deadline) throw new Error("Superslice timeout");
    await sleep(1500);
    r = await fetch(SS_URL + "/slices/" + j.id, { headers: H });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error("Superslice poll " + r.status);
  }
  if (j.status === "failed" || !j.result) throw new Error("Superslice failed: " + JSON.stringify(j.error || {}));
  return { secs: j.result.print_time_s, grams: +(+j.result.filament_g).toFixed(2), source: "superslice", engine: j.engine && j.engine.version };
}

const API_KEY = process.env.API_KEY || "";                       // optional: if set, /slice needs header  X-API-KEY: <this key>
const RATE = +process.env.RATE_PER_HOUR || 30;                   // max slices per IP per hour (protects your VPS)
const hits = {};
function guard(req, res, next) {
  if (API_KEY && req.headers["x-api-key"] !== API_KEY) return res.status(401).json({ ok: false, error: "Invalid API key" });
  const ip = req.ip, now = Date.now(); hits[ip] = (hits[ip] || []).filter(t => now - t < 3600000);
  if (hits[ip].length >= RATE) return res.status(429).json({ ok: false, error: "Too many requests, try later" });
  hits[ip].push(now); next();
}
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 100 * 1024 * 1024 } });
const app = express(); app.set("trust proxy", 1); app.use(cors({ origin: ORIGIN }));
app.use(express.static(path.join(__dirname, "public")));   // the website (index.html) is served from the same server

// one slice at a time per CPU-ish: simple queue so the server never overloads
let busy = Promise.resolve();
const enqueue = fn => (busy = busy.then(fn, fn));

function readJson(f) { return JSON.parse(fs.readFileSync(f, "utf8")); }

function buildProcess(layer, infill) {
  const p = readJson(path.join(PDIR, "process.json"));
  p.layer_height = String(layer);
  p.sparse_infill_density = infill + "%";
  const f = path.join(os.tmpdir(), "proc_" + process.pid + "_" + Date.now() + ".json");
  fs.writeFileSync(f, JSON.stringify(p)); return f;
}

function parseResult(dir) {
  const files = fs.readdirSync(dir);
  const z = files.find(f => /\.3mf$/i.test(f));
  if (z) {
    const zip = new AdmZip(path.join(dir, z)), si = zip.getEntry("Metadata/slice_info.config");
    if (si) {
      const x = si.getData().toString("utf8");
      const pred = [...x.matchAll(/key="prediction"\s+value="([\d.]+)"/g)].reduce((a, m) => a + +m[1], 0);
      const g = [...x.matchAll(/used_g="([\d.]+)"/g)].reduce((a, m) => a + +m[1], 0);
      if (pred > 0 && g > 0) return { secs: Math.round(pred), grams: +g.toFixed(2), source: "slice_info" };
    }
    const ge = zip.getEntries().find(e => /Metadata\/plate_\d+\.gcode$/i.test(e.entryName));
    if (ge) { const r = fromGcode(ge.getData().toString("utf8").slice(0, 60000)); if (r) return r; }
  }
  const gc = files.find(f => /\.gcode$/i.test(f));
  if (gc) { const r = fromGcode(fs.readFileSync(path.join(dir, gc), "utf8").slice(0, 60000)); if (r) return r; }
  return null;
}
function fromGcode(t) {
  const m = /total estimated time:\s*((?:\d+d\s*)?(?:\d+h\s*)?(?:\d+m\s*)?(?:\d+s)?)/i.exec(t), g = /total filament weight \[g\]\s*:\s*([\d.]+)/i.exec(t);
  if (!m || !g) return null;
  const q = (re) => { const r = re.exec(m[1]); return r ? +r[1] : 0; };
  const secs = q(/(\d+)d/) * 86400 + q(/(\d+)h/) * 3600 + q(/(\d+)m/) * 60 + q(/(\d+)s/);
  return secs ? { secs, grams: +g[1], source: "gcode" } : null;
}

app.get("/health", (_, res) => res.json({ ok: true }));

app.post("/slice", guard, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: "No file" });
  const layer = [0.12, 0.2, 0.24].includes(+req.body.layer) ? +req.body.layer : 0.2;
  const infill = Math.min(100, Math.max(0, Math.round(+req.body.infill || 20)));
  const mat = ["PLA", "PETG", "ABS", "TPU"].includes(req.body.mat) ? req.body.mat : "PLA";
  const ext = (path.extname(req.file.originalname).toLowerCase().match(/^\.(stl|obj|3mf)$/) || [".stl"])[0];
  const input = req.file.path + ext; fs.renameSync(req.file.path, input);
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "slice_"));
  const filament = path.join(PDIR, "filament_" + mat + ".json");
  const cleanup = (extra) => { [input, outDir, extra].forEach(p => p && fs.rmSync(p, { recursive: true, force: true })); };
  if (SS_KEY) {
    return enqueue(() => supersliceSlice(input, req.file.originalname || ("model" + ext), layer, infill, mat)
      .then(out => res.json(Object.assign({ ok: true, layer, infill, mat }, out)))
      .catch(e => { console.error("superslice error:", e.message); res.status(502).json({ ok: false, error: "Slicing failed" }); })
      .finally(() => cleanup()));
  }
  if (!fs.existsSync(filament) || !fs.existsSync(path.join(PDIR, "printer.json")) || !fs.existsSync(path.join(PDIR, "process.json"))) {
    cleanup(); return res.status(500).json({ ok: false, error: "Profile files missing on server (see README)" });
  }
  enqueue(() => new Promise(done => {
    const proc = buildProcess(layer, infill);
    const args = [
      "--load-settings", path.join(PDIR, "printer.json") + ";" + proc,
      "--load-filaments", filament,
      "--slice", "0", "--export-3mf", "sliced.3mf", "--outputdir", outDir, input];
    const parts = BIN.split(" "), cmd = parts[0], pre = parts.slice(1);
    console.log("SLICE", layer, infill + "%", mat, path.basename(input));
    execFile(cmd, pre.concat(args), { timeout: TIMEOUT, maxBuffer: 50 * 1024 * 1024 }, (err, so, se) => {
      let out = null; try { out = parseResult(outDir); } catch (e) {}
      if (out) res.json(Object.assign({ ok: true, layer, infill, mat }, out));
      else { console.error("slice failed", err && err.message, String(se).slice(-600)); res.status(500).json({ ok: false, error: "Slicing failed" }); }
      cleanup(proc); done();
    });
  }));
});

app.listen(PORT, () => console.log("PrintQuick slice server [" + (SS_KEY ? "Superslice API" : "local Bambu Studio") + "] on :" + PORT + "  ->  open http://localhost:" + PORT));
