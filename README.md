# ReUnite · AI-powered Lost & Found

Campus lost & found, on autopilot. A multi-agent pipeline connects lost-item
reports with found-item submissions by analysing **images, descriptions,
categories, locations and timestamps**, verifies ownership with a private Q&A
challenge, notifies the right people, and coordinates the final pickup.

## Quick start

```powershell
.\run.ps1
# or: python -m uvicorn backend.main:app --reload --port 8000
```

Open http://localhost:8000. The database seeds itself with a demo dataset on
first launch (including synthetic item photos).

Requirements: Python 3.10+, `fastapi`, `uvicorn`, `pillow`, `python-multipart`.

## The agent crew

| Agent | Job |
| --- | --- |
| **Intake Agent** | Normalises reports, cleans fields, infers the category from text |
| **Vision Agent** | Fingerprints photos: aHash + dHash + 64-bin colour histogram |
| **Matching Agent** | Scores lost ↔ found pairs across five signals, proposes matches ≥ 50% |
| **Verification Agent** | Builds ownership questions from the finder's private details, grades answers |
| **Notification Agent** | Keeps people in the loop at every step |
| **Recovery Agent** | Arranges pickup, issues a hand-off code, closes the loop |

The **Orchestrator** routes each event:

```
report → Intake → Vision → Matching → Verification → Notification
verify → Verification → Notification
claim  → Recovery → Notification
```

Every agent step is streamed to the live activity feed in the UI.

## Matching score

Weighted blend (renormalised when a photo is missing on either side):

| Signal | Weight | How |
| --- | --- | --- |
| Text | 40% | Token Jaccard + TF cosine over title/description |
| Image | 25% | 65% perceptual hash (aHash/dHash) + 35% colour-histogram cosine |
| Category | 15% | Exact match, or partial for related groups |
| Location | 10% | Token overlap of location strings |
| Time | 10% | Decays linearly over a 30-day horizon |

## Ownership verification

When a match is proposed, the Verification Agent turns the finder's **private
details** (never shown publicly) into up to three questions. Answers are graded
fuzzily (containment / token overlap / edit ratio); a match passes at ≥ 55%
average with enough strong answers. Only then can a pickup be arranged.

## Lightweight by design

- Uploads are capped at **10 MB** and validated server-side.
- Images are downscaled to ≤ 512 px before storage and analysis.
- Fingerprints run on 8×8 / 9×8 thumbnails and a 64-bin histogram — milliseconds
  per image, no ML models, no GPU.

## Project layout

```
backend/
  main.py            FastAPI routes + demo controls
  database.py        SQLite schema and helpers
  textsim.py         Text similarity
  vision.py          Image fingerprinting (aHash/dHash + colour histogram)
  scoring.py         Weighted match scoring
  seed.py            Demo dataset with synthetic photos
  agents/            One file per agent + orchestrator
frontend/
  index.html, styles.css, app.js   Single-page UI, no build step
data/                SQLite DB + uploaded images (created at runtime)
```

## Demo script (2 minutes)

1. Open the dashboard — seeded matches are already there.
2. Click **▶ Demo**: a simulated lost report is filed; watch the agents work in
   the live feed and a new match appear.
3. Open **Matches → Verify ownership**, answer the finder's questions.
4. On success, **Arrange pickup** → a hand-off code is issued and both parties
   are notified.

`POST /api/demo/reset` wipes and reseeds the demo data.

## Deploy to GitHub + Vercel

The repo is intentionally tiny (< 1 MB of source; runtime data is git-ignored).

**1. Push to GitHub** (create an empty repo named `reunite` first):

```powershell
git init
git add .
git commit -m "ReUnite: AI-powered Lost & Found platform"
git branch -M main
git remote add origin https://github.com/<your-username>/reunite.git
git push -u origin main
```

**2. Deploy on Vercel**:

- Go to [vercel.com/new](https://vercel.com/new) and import the GitHub repo, **or** run `npx vercel --prod` from this folder.
- Vercel auto-detects the FastAPI app via `app.py` (the entrypoint that re-exports
  `backend.main:app`). No build command or output directory is needed.
- `vercel.json` only sets a 30s function timeout.

**Notes for the deployed demo**

- The filesystem on Vercel is read-only except `/tmp`, so the SQLite database and
  uploaded images live in `/tmp/reunite` there (see `backend/database.py`). Each
  cold start reseeds the demo data, which is perfect for a hackathon demo but not
  for durable storage. For persistence, point `LOSTFOUND_DB` at a mounted volume
  or swap SQLite for a hosted database.
- Uploads are still capped at 10 MB and downscaled before storage.
