# Reunit

**AI-powered Lost & Found for campus life.** Reunit connects lost-item reports with found-item submissions using image intelligence, multi-agent matching, ownership verification and coordinated recovery.

Built for a hackathon sprint with **zero runtime dependencies** - plain Node.js on Vercel.

---

## How it works

Every report runs through an agentic pipeline (each step is logged and visible in the **Agents** tab):

```
Intake → Vision → Matching → Verification → Notification → Recovery
```

| Agent | Job |
| --- | --- |
| **Intake Agent** | Normalizes the report, infers the category from the text when it is not given |
| **Vision Agent** | Analyzes the image fingerprint (64-bit dHash/aHash + 4×4×4 color signature, computed on the content bounding box) |
| **Matching Agent** | Scores every open item of the opposite type and opens match cases above a confidence threshold |
| **Verification Agent** | Generates ownership questions from the finder's private details and grades the owner's answers |
| **Notification Agent** | Alerts both sides when a potential match is opened |
| **Recovery Agent** | Creates a claim with a pickup code, coordinates the hand-off and closes the case |

### Matching signals

| Signal | Weight | Method |
| --- | --- | --- |
| Description | 45% | tf-idf cosine + Jaccard over title & description |
| Image | 25% | difference/average hash Hamming similarity + color histogram cosine (re-weighted away when no photo exists) |
| Category | 15% | exact or related-category group |
| Location | 10% | building-level fuzzy match + token overlap |
| Time | 5% | exponential decay on the gap between occurrence times |

### Ownership verification

Finders record private details (color, marks, contents). The verification agent turns them into challenge questions; the owner's answers are graded with token overlap + Levenshtein similarity. A match needs an average similarity of 55% (and the color answer at least 40%) to pass. Answers are never shown, expected values never leave the server.

### Optional Gemini semantic grading

Set `GEMINI_API_KEY` and the verification agent grades answers **semantically** with Gemini (e.g. "my dog is on the wallpaper" ≈ "golden retriever photo on the lock screen") instead of pure string similarity. On any API error or timeout it silently falls back to the deterministic grader - the app works with or without the key.

```bash
# PowerShell (local)
$env:GEMINI_API_KEY="your-key"; npm start
# bash
GEMINI_API_KEY=your-key npm start
```

Optional: `GEMINI_MODEL` (default `gemini-2.5-flash`).

For Vercel: Project → Settings → Environment Variables → add `GEMINI_API_KEY` (never commit it).

### Privacy

- The API never returns the finder's private details or the expected answers (`lib/store.js` strips them).
- `data/` and `scripts/` are blocked from static serving.

---

## Run locally

Requires Node.js 20+. No `npm install` needed - there are no dependencies.

```bash
npm start            # http://localhost:3000
```

Optional: regenerate the demo seed images and data:

```bash
npm run seed
```

## Project layout

```
index.html            single-page app shell
assets/               app.js, styles.css, vision.js (browser fingerprinting)
api/index.js          Vercel serverless entrypoint (all /api routes)
lib/router.js         API router shared by server.js and Vercel
lib/agents.js         multi-agent workflow + orchestrator
lib/matching.js       weighted scoring engine
lib/fingerprint.js    perceptual hashing / color signatures (browser + Node)
lib/text.js           tf-idf, fuzzy ratios, answer grading
lib/store.js          in-memory store seeded from data/seed.json
server.js             zero-dependency local dev server
scripts/gen-seed.js   generates demo images + seed data
data/seed.json        demo dataset (generated)
```

## API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/state` | Full snapshot: items, matches, claims, notifications, activity, stats |
| POST | `/api/reports` | Submit a lost/found report; runs the agent pipeline |
| POST | `/api/matches/:id/verify` | Submit ownership answers `{ answers: [{ questionId, answer }] }` |
| POST | `/api/matches/:id/confirm` | Confirm pickup (closes the claim) |
| POST | `/api/matches/:id/reject` | Dismiss a match |
| POST | `/api/notifications/read` | Mark all notifications read |
| POST | `/api/reset` | Reset to demo data |

## Deploy to GitHub + Vercel

The repo is already initialized as a **single branch (`main`)** with one commit.

1. Create an empty repo on GitHub (e.g. `reunit`) and push:

   ```bash
   git remote add origin https://github.com/<you>/reunit.git
   git push -u origin main
   ```

2. Import the repo at [vercel.com/new](https://vercel.com/new). Vercel detects the static frontend + `api/` functions automatically - no build step, no environment variables needed.

3. Done. `https://<project>.vercel.app` serves the app.

## Notes & limitations

- State lives in memory inside a single serverless function instance (shared across all `/api` routes by design). It is reseeded on a cold start - perfect for a demo, and ready to be swapped for a database (the store is the only persistence boundary).
- Image fingerprints are computed in the browser; only the small hash + a compressed thumbnail travel to the server.
- No API keys, no paid services, no ML dependencies - the whole intelligence layer is deterministic and explainable.
