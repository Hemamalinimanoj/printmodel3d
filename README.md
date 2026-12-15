# PrintQuick

Online 3D-print quote website + slicing API.
Customer uploads STL/OBJ/3MF -> server slices it (Bambu Studio engine via Superslice, or local Bambu Studio CLI) -> returns **real print time + filament grams** -> website shows the price.

## Folder structure

```
printquick/
├── server.js            Express server (serves website + POST /slice + GET /health)
├── package.json
├── render.yaml          Render blueprint (1-click deploy)
├── .env.example         All env variables (copy to .env locally)
├── .gitignore
├── public/              Website (index.html, jszip.min.js)
├── profiles/            Bambu Studio presets (only used in local-CLI mode)
├── php-proxy/           Optional: hide API key behind a PHP/MySQL host
├── scripts/             start.bat / test.bat (Windows local helpers)
└── docs/                Older setup notes (VPS, Superslice, Windows, Bambu CLI)
```

## Run locally

```bash
npm install
cp .env.example .env      # then fill SUPERSLICE_API_KEY
export $(grep -v '^#' .env | xargs)   # Linux/Mac   (Windows: use scripts/start.bat)
npm start                 # http://localhost:3000
```

Test:
```bash
curl -F file=@model.stl -F layer=0.20 -F infill=15 -F mat=PLA http://localhost:3000/slice
```

## Deploy on Render

1. Push this repo to GitHub.
2. Render -> **New +** -> **Blueprint** (or **Web Service**) -> pick the repo.
   - Build: `npm install`  |  Start: `npm start`  |  Health check: `/health`
3. Environment tab -> add `SUPERSLICE_API_KEY` (from https://app.superslice.co -> Keys, scope `slices:write`).
4. Deploy -> open `https://<your-app>.onrender.com`. Website and `/slice` are on the same URL, so no extra config.

> Render cannot run the Bambu Studio AppImage, so use **Superslice mode** there.
> Free plan sleeps after ~15 min idle (first request is slow). Use Starter for always-on.
> Local Bambu CLI mode needs a VPS - see `docs/VPS_SETUP.txt`.

## Config to fill before going live (public/index.html)
- `RAZORPAY_KEY` - your Razorpay **Key ID** only (public key is OK in frontend; never put the secret there).
- `SLICE_ENDPOINT` - keep `"/slice"` when website + server are together.

## Security notes
- Never commit `.env` or real keys (`.gitignore` already blocks them).
- Set `ALLOW_ORIGIN` to your real domain after launch.
