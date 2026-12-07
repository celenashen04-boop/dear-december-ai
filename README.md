# Dear December

Anonymous Christmas letters, illustrated seals, and a globe of shared feelings. Built with Next.js, React, and private Vercel Blob storage.

## Development

Use Node 24 and npm:

```sh
npm ci
npm test
npm run build
npm run dev
```

The page and fictional examples render without storage credentials. Sending and loading real letters require the private Blob store connected to the Vercel project. For local development, link to the existing PAi / dear-december project and use `vercel env pull .env.local`; never commit environment secrets.

## Git deployment

Repository: https://github.com/celenashen04-boop/dear-december-ai

Vercel project: `dear-december` in the `PAi` team. Pushes to the production branch build the app through Vercel's Git integration. `vercel.json` selects Next.js, a clean npm install, and the San Francisco function region. Storage is connected in Vercel with a server-only environment variable.

The AI endpoints run the same quantized models on CPU in Vercel Functions. Model downloads use a temporary directory on Vercel and `.model-cache/` during local development. A new function instance downloads its model on first use, so the first letter sent (which reads its feeling in `/api/letters`) or first photo read can take longer. `/api/letters`, `/api/emotion` and `/api/face-emotion` allow up to 300 seconds and retry loading after a failed download. The Vercel install skips CUDA, and function tracing includes the Linux x64 ONNX runtime while excluding binaries for other platforms. Photos and letters continue to use the project's existing Blob store.

The original ChatGPT Sites deployment is a separate installation with its own Cloudflare D1 records. This Vercel deployment starts with separate storage; it does not delete or move records from the original.

## Experience and privacy

- Paper-textured stationery, self-hosted typewriter and handwriting fonts, optional typing audio.
- Local drafts, 2,000-character letters, six illustrated sticker seals, six writer-selected feelings.
- City selection or permission-based geolocation converted to a supported city in the browser. Exact coordinates are not sent to the server.
- Draggable globe, readable letters, keyboard controls, responsive layouts, and reduced-motion support.
- Fictional examples are labeled and are never written to shared storage.

The application stores no author profiles, emails, IP addresses, or exact device coordinates. Published letter text and selected cities are readable by visitors who can access the website. Hosting infrastructure may retain its own operational logs. Vercel deployment protection controls who can visit the deployment; the application does not change that protection.

## API and persistence

- `GET /api/letters`: latest 300 anonymous letters.
- `POST /api/letters`: `{ id, body, emotion, sticker, cityId }`, with validation and UUID-based idempotency.
- `GET /api/tree`: latest 24 ornament instructions (letter ID, slot, color, animation pattern). Contains no letter text or location. Physical ESP32 firmware is a separate integration.

Each letter is an immutable private JSON object. A recent-letter index uses conditional writes with ETags to avoid lost updates during concurrent submissions. Retries repair partial index writes and never duplicate or replace an accepted letter. Older canonical letters remain stored even when they leave the 300-letter display window. This storage layout is designed for a small installation, not a high-volume social network.

Emotions are selected by the writer rather than inferred by AI. `npm test` covers concurrent submission, duplicate retries, partial-write recovery, and the bounded recent-letter window.

## Assets

Custom SVG artwork is authored for this project. Caveat, DM Sans, and Special Elite come from Google Fonts; license files are in `public/fonts/`. World land geometry is public-domain Natural Earth 1:110m land: https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson.

## Local AI prototype (this copy)

This copy adds AI feeling detection and runs fully on your own computer.

- `npm run dev`, then open http://127.0.0.1:3000.
- Writers don't pick a feeling. When a letter is sent, `/api/letters` reads it sentence by sentence with a local model and saves every one of the tree's 4 feelings that makes up at least 25% of it (strongest first in `feelings`, strongest also in `emotion`): joy (red LED), sadness (green), anger (blue), surprise (yellow). `POST /api/emotion` with `{text}` shows what a letter would get.
- Model: `SamLowe/roberta-base-go_emotions-onnx`, run locally with `@huggingface/transformers` (no API key). It was trained on GoEmotions, 58k Reddit comments labelled with 27 emotions + neutral. Those labels are grouped into the 4 tree feelings in `app/lib/letter-feeling.ts` (`WORD_FEELING`). The first request downloads the model (~125 MB) into `.model-cache/`.
- Without `BLOB_READ_WRITE_TOKEN`, letters are saved as JSON files in `.local-data/` instead of Vercel Blob. Delete that folder to start over.

### Photos and face emotions (this copy)
- On the letter page, writers can add an optional holiday photo or postcard (resized in the browser to max 1200px JPEG).
- **Face finding:** MediaPipe Face Detector (BlazeFace short range) runs in the browser. Its wasm and model live in `public/mediapipe/`, so no request goes to Google.
- **Face emotions:** `POST /api/face-emotion` with `{ faces: [dataURL, ...] }` (small face crops, max 12). Uses `Xenova/facial_emotions_image_detection` (ViT, 7 expressions) through transformers.js, on this computer, no key. Returns each face's expression and feeling plus an overall feeling. Expressions map to the tree's feelings: happy → joy, sad/fear → sadness, angry/disgust → anger, surprise → surprise; neutral counts for nothing.
- Writers no longer pick a feeling: `/api/letters` reads it on the server (70% words, 30% faces) and saves one of the 4 tree feelings.
- Photos are stored apart from letters (`photos/<id>.json`) and served at `GET /api/letters/<id>/photo`. The ESP32 `/api/tree` feed is unchanged.

### Tree feed for the ESP32 (this copy)
`GET /api/tree` is read-only and protected by the site's own API key: set `TREE_API_KEY` (make one with `openssl rand -hex 24`) in `.env.local` locally and in Vercel's Environment Variables, and send it in the `x-api-key` header. Wrong or missing key gives 401; if `TREE_API_KEY` is unset the feed is open (local testing only). Besides `ornaments`, it now returns:
- `counts`: votes for joy, sadness, anger and surprise over the latest 24 letters. Each letter gives 1 vote to each of its feelings, plus 1 vote for its photo's feeling (most common face feeling) when it has a photo with faces.
- `topWhite`: true when joy is more than half of the votes.
- Per ornament: `feeling` and `photoFeeling`.

To let the ESP32 reach this computer, run `npm run dev:lan` (listens on the local network) and use `http://<your Mac IP>:3000/api/tree`. Find the IP with `ipconfig getifaddr en0`. The sketch is `../dear_december_tree/dear_december_tree.ino`.
