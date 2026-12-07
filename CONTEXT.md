# Dear December: project context (for people and coding agents)

Read this first. It explains what the project is, how the pieces connect, what is done, and what is left.

**GitHub (this version):** https://github.com/celenashen04-boop/dear-december-ai

```bash
git clone https://github.com/celenashen04-boop/dear-december-ai.git
```

## 1. What it is

**Course:** UC Berkeley DES INV 202, ESP32 Ambient Display assignment (Fall 2026).
**Brief:** an ambient display driven by an ESP32 that reads live data from a web API. It must have no screen and a museum-quality finish.

**Dear December** has two parts:

1. **Website.** People write short anonymous Christmas letters, pick a sticker and a city; the site reads the feeling. The home page shows a globe with a **place search** (city, country or region) and, beside it, the **tree lit by that place's letters** (`components/TreeLights.tsx`, same counting as `/api/tree`). Writers pick their city with a search box. Each letter appears as an envelope on a 3D globe. Writers can attach a holiday photo or postcard.
2. **Desk tree.** A 3D-printed Christmas tree with 4 LED ornaments and a white top orb. An ESP32 reads the website's `/api/tree` feed and lights each ornament by how common its feeling is.

**Feelings → colours → LEDs** (`app/lib/data.ts`):

| Feeling (id) | LED colour | LED pin | Website colour |
|---|---|---|---|
| Joy (`joy`) | red | 13 | #bf7460 |
| Sadness (`sadness`) | green | 27 | #7c8d68 |
| Anger (`anger`) | blue | 33 | #738eaa |
| Surprise (`surprise`) | yellow | 22 (SCL) | #b99543 |
| Top orb | white (RGB on 14, 32, 15) | | on when joy is over half of the votes |

**Why these 4:** both AI models read them directly. The face model has happy, sad, angry and surprise; the word model has joy, sadness, anger and surprise. So a photo and a letter can agree on the same feeling.

`data.ts` still defines the older feelings (joyful, hopeful, sad, homesick, grateful, tender, mixed) so older letters display. In `/api/tree` they count as the nearest new feeling: joyful, hopeful, grateful and tender → joy; sad and homesick → sadness; mixed is not counted. New letters only ever get one of the 4 tree feelings, and the globe key shows only those 4.

## 2. Repository layout

The original site is by a teammate: GitHub `kristinyangpi/dear-december`, deployed at https://dear-december-delta.vercel.app/. **The live site does not have the AI, photo or counts features yet.** This repository is an extended copy.

```
app/
  components/December.tsx   main client component: globe home, letter writing, sealing, reading, info dialog
  components/Globe.tsx      d3-geo orthographic globe with envelope markers (turns to a searched place)
  components/TreeLights.tsx the lit tree drawing (home page + /tree)
  components/SearchBox.tsx  search box with suggestions (place search, city picker)
  lib/regions.ts            searchable places: continents, countries, cities
  components/Artwork.tsx    hand-drawn SVG stickers and icons
  lib/data.ts               feelings, stickers, cities, sample letters, Letter type
  lib/faces.ts              browser: shrink photo, MediaPipe face detection, crop faces
  lib/feelings.ts           face expression → 4 tree feelings; photoFeeling()
  api/letters/route.ts      GET recent letters, POST a letter (optional photo)
  api/letters/[id]/photo    GET a letter's photo (JPEG)
  api/emotion/route.ts      POST {text, faces?} → the feeling a letter would get (testing)
  lib/letter-feeling.ts     server: words + faces → one of the 4 tree feelings (used on send)
  api/face-emotion/route.ts POST {faces:[dataURL]} → expression + feeling per face (local AI)
  api/tree/route.ts         GET feed for the ESP32
db/index.ts                 storage: Vercel Blob if BLOB_READ_WRITE_TOKEN is set, else JSON files in .local-data/
db/letter-store.ts          immutable letters + recent index with etag-guarded writes
public/mediapipe/           MediaPipe wasm + BlazeFace model (served locally, nothing sent to Google)
hardware/                   ESP32 sketch + wiring sheet (see section 5)
```

**Stack:** Next.js 16 (App Router), React 19, TypeScript, d3-geo, `@huggingface/transformers` v3 (ONNX on Node), `@mediapipe/tasks-vision`, Vercel Blob. Fonts: DM Sans (body), Fraunces (headings, via next/font), Special Elite (letter paper), Caveat (a few handwritten margin notes only).

## 3. How the feelings are read (AI)

The AI models need no API key. Both models download once from Hugging Face into `.model-cache/` (about 200 MB), then run on the computer.

**Words:** `SamLowe/roberta-base-go_emotions-onnx`, which knows 27 emotions plus neutral, grouped into the 4 tree feelings:
- joy, amusement, excitement, pride, love, gratitude, admiration, relief, approval, caring, optimism → joy
- sadness, grief, disappointment, remorse, fear, nervousness, embarrassment → sadness
- anger, annoyance, disgust, disapproval → anger
- surprise, realization, curiosity, confusion → surprise
- neutral and desire count for nothing

`POST /api/emotion` with `{text, faces?}` returns the feeling a letter would get, for testing.

**Photo faces:**
1. **Browser (`lib/faces.ts`):** MediaPipe BlazeFace (short range) finds up to 12 faces and crops each one to 224 px. BlazeFace shrinks what it sees to 128 px, so on its own it misses small faces in group photos. It therefore also scans the photo in overlapping tiles (2×2, 3×3, 4×4, 30% overlap), skips boxes cut by a tile edge, merges duplicates (keeps the surest), and drops boxes over 3× the typical face width (shadows, patterns). Tested on a night group photo of 11 people: 0 faces before, 9 after, in about 0.4 s.
2. **Server (`POST /api/face-emotion`):** `Xenova/facial_emotions_image_detection` (ViT) reads each crop as one of 7 expressions. Each expression maps to one tree feeling:
   - happy → joy
   - sad, fear → sadness
   - angry, disgust → anger
   - surprise → surprise
   - neutral → nothing
3. **Photo feeling:** each face votes for its top expression, weighted by confidence.

**The letter's feelings:** writers do not pick a feeling. When a letter is sent, `/api/letters` reads it on the server (`app/lib/letter-feeling.ts`):
- The words are read **sentence by sentence** (and "…, but …" halves), so one strong sentence can't drown out the others. Each sentence's scores are added as they are, so emotional sentences count more than plain ones.
- Blend: 70% words + 30% photo faces (words only if there is no photo with faces).
- A letter can have **more than one feeling**. Every feeling with at least 25% of the blended score is kept (`MIN_SHARE`). They are saved strongest first in `letter.feelings`, and the strongest is also saved as `letter.emotion`. Older letters have only `emotion`.
- If the word model fails, it uses the photo, else falls back to joy.

Examples: "I got the job, but I'm sad to leave my friends" → joy + sadness. "I'm furious my flight got cancelled. I'm heartbroken I'll miss Christmas" → sadness + anger. "Best party, love my family" → joy only.

## 4. The ESP32 feed: `GET /api/tree`

Read-only, `Cache-Control: no-store`, protected by the site's own API key (`x-api-key` header).

**API key (`TREE_API_KEY`):** the tree feed is protected by the site's own API key.
- Make one: `openssl rand -hex 24`.
- Local: put `TREE_API_KEY=<key>` in `.env.local` (git-ignored; never commit it), then restart `npm run dev` / `npm run dev:lan`.
- Deployed: Vercel → project → Settings → Environment Variables → add `TREE_API_KEY` (Production), then redeploy.
- ESP32: paste the same value into `API_KEY` in the sketch. It is sent as the `x-api-key` header (`?key=` in the URL also works, for testing in a browser).
- Wrong or missing key → HTTP 401. If `TREE_API_KEY` is not set at all, the feed stays open (local testing only).


```json
{
  "updatedAt": "2026-12-05T21:26:39.863Z",
  "counts": { "joy": 3, "sadness": 2, "anger": 1, "surprise": 1 },
  "total": 7,
  "topWhite": true,
  "ornaments": [
    { "id": "…", "ornament": 0, "feeling": "joy", "feelings": ["joy", "sadness"], "photoFeeling": "joy", "color": "#bf7460", "pattern": "bloom" }
  ]
}
```

**How the votes are counted:** each of the latest 24 letters gives 1 vote to **each** of its feelings (a joy + sadness letter adds 1 to joy and 1 to sadness). A letter whose photo has faces gives 1 more vote for the photo's feeling. Older letters count as the nearest new feeling; mixed is not counted.

**Top orb:** `topWhite` is true when joy is more than half of the votes.

## 5. Hardware

- **Board:** Adafruit Feather HUZZAH32 (ESP32), Arduino-ESP32 core 3.x/4.x (`ledcAttach` / `ledcWrite`).
- **Wiring:** `hardware/feather-tree-wiring.html` (open in a browser). Each LED is driven straight from its pin through a 220 Ω resistor soldered inline in the ornament cable. Every black (−) wire goes to the top − rail, which connects to GND.
- **Breadboard holes:**

  | Light | Pin | Breadboard hole |
  |---|---|---|
  | LED1 | 13 | 11j |
  | LED2 | 27 | 13j |
  | LED3 | 33 | 14j |
  | LED4 | SCL/22 | 18j |
  | Top orb R | 14 | 17j |
  | Top orb G | 32 | 16j |
  | Top orb B | 15 | 15j |

- **Spare pins if one dies:** A0 = 26, A1 = 25, A5 = 4, 21, MO = 18, MI = 19. A3 is input-only, so don't use it for an LED.
- **Sketch:** `hardware/dear_december_tree/dear_december_tree.ino`. It needs the ArduinoJson v7 library. Set `WIFI_NAME`, `WIFI_PASS`, `API_URL` and `API_KEY` (= `TREE_API_KEY`). Every 10 s it reads `counts` and `topWhite`. Each LED's brightness is 12 + 243 × (its share of the votes). On the top orb, red is driven at 60 so the mix looks white.
- **3D print:** in the zip package under `3d-print/` (not in this repo). `make_tree.py` makes the parts: tree front/back halves with wire grooves, hollow base for the ESP32 and battery, 4 hooks, 4 teardrop ornaments, and the top orb.

## 6. Run it

```bash
npm install
npm run dev          # http://localhost:3000 (this computer only)
npm run dev:lan      # same, but reachable from the ESP32 on the same Wi-Fi
npm run typecheck
```

**Connecting the tree:**
1. Put the Mac and the ESP32 on the same 2.4 GHz Wi-Fi. A phone hotspot is easiest; campus Wi-Fi usually blocks device-to-device traffic.
2. Run `ipconfig getifaddr en0` to get the Mac's IP.
3. In the sketch, set `API_URL = "http://<IP>:3000/api/tree"` and `API_KEY` to the `TREE_API_KEY` from `.env.local`.

**Data:** without `BLOB_READ_WRITE_TOKEN`, letters and photos are saved in `.local-data/` (git-ignored). Photos are stored separately at `photos/<id>.json` and served from `/api/letters/<id>/photo`.

## 7. Status

**Done and tested:**
- Globe home page with a Write a letter button and an "i" info dialog.
- No feeling picker: the server reads each letter's feeling (words + photo) when it is sent. Tested on sample letters for all 4 feelings.
- Photo upload, sending, and display on cards and the reading dialog.
- "No faces" path.
- `/api/tree` counts.
- Sketch compiles for `esp32:esp32:featheresp32` (84% of flash).

**Not done or not verified yet:**
- Face reading on a real photo of people. The pipeline runs end to end, but it has only been tried on a photo with no faces.
- Running the sketch on the real board and tree.
- **Deploying:** the live Vercel site still runs the original code. Deploying this version would need the ONNX models to run on Vercel functions (large; may need a different host or a hosted model API) plus a Blob store for photos.
- `circuit.md` / `circuit.html` / `breadboard-steps.html` in the package's `older-designs/` folder describe an earlier transistor-based design with different pins. **Use `feather-tree-wiring.html`.**
- Optional idea: animate each LED with its website pattern (bloom, breathe, slow-fade, twinkle) instead of steady brightness.
- Privacy: photos are public. The send step warns writers to only share pictures everyone in them would be happy to see online.
