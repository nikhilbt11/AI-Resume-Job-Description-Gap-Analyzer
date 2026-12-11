# Architecture

## System diagram

```text
Current flow

  Browser (Next.js App Router)
    PDF file, job description, analysis, and reviewed resume draft in React state
    Guest UUID in browser storage
             |
             | GET /api/health, POST /api/guest/session
             | POST /api/analyze (multipart upload and progress)
             | POST /api/tailor (original scan payload)
             v
  Express API (TypeScript)
    CORS, Helmet, JSON parser, JSON error handler
    In-memory IP request limiter and guest scan reservations
    PDF text extraction -> section-aware chunks
    Gemini -> JD requirements and resume / requirement embeddings
    Cosine similarity + exact keyword evidence -> score and gaps
    Gemini structured proposals -> source checks -> projected coverage

Planned analysis and account flow

  Next.js workspace
             |
             v
  Express API
    Approved edits -> PDF / DOCX export
    Accounts and credit ledger <-> MongoDB via Mongoose
    Credit pack checkout <-> Razorpay -> verified webhook -> credit ledger
```

## Folder structure

```text
frontend/
  app/                     App Router layout, homepage, and global styling
  components/              Workspace, PDF upload, analysis results, and diff review
  lib/                     Typed API calls, result validation, and guest ID storage
  .env.local.example
  package.json
  tsconfig.json
  postcss.config.mjs
  next.config.ts

backend/
  src/
    server.ts              Environment and server startup
    app.ts                 Express setup and health route
    api.ts                 Response types and error handling
    guest.ts               Guest eligibility and rate limiting
    routes/analyze.route.ts   Multipart ingestion and analysis progress
    routes/tailor.route.ts    Tailoring requests for completed scans
    scan-registry.ts        Temporary scan fingerprint and baseline score
    services/parser.service.ts    PDF text extraction and section chunking
    services/rag.service.ts       Gemini requirements, embeddings, and scoring
    services/tailor.service.ts    Grounded structured extraction and rewriting
  .env.example
  package.json
  tsconfig.json

shared/
  tailor.d.ts              Analysis payload and tailoring response types
```

## Local development

Use Node.js 22.3 or newer. Open a terminal in each app folder and run `npm ci` and `npm run dev`. The frontend runs at `http://localhost:3000` and the API at `http://localhost:5000`. Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY` there. The server reads the key and never sends it to the browser. The example enables `DEV_BYPASS_LIMIT=true` for repeat scans in local development. The server ignores that flag when `NODE_ENV=production`. To override the frontend API URL, copy `frontend/.env.local.example` to `frontend/.env.local` and edit it. Restart both servers after changing environment values. Run `npm run typecheck` and `npm run build` in each app to check TypeScript and compile for production.

## API contracts

The backend uses the envelope `{ success: boolean, message: string, data?: unknown }`. Successful responses include `data`. Errors use HTTP status codes and omit `data`.

| Status | Endpoint | Request | Success data |
| --- | --- | --- | --- |
| Implemented | `GET /api/health` | None | `{ status: "ok", uptime: number, timestamp: string }`, with uptime in seconds and timestamp in ISO 8601 |
| Implemented | `POST /api/guest/session` | JSON `{ guestId: string }` with a v4 UUID | `{ guestId: string, scansRemaining: 0 \| 1, bypassLimit?: true }` |
| Implemented | `POST /api/analyze` | Multipart fields `resume` (PDF up to 5 MB), `jdText` (50–20,000 trimmed characters), and `guestId` (v4 UUID) | Scan ID, role title, 0–100 baseline score, keyword evidence and gaps, resume chunks, and JD summary |
| Implemented | `POST /api/tailor` | JSON with the original `scanId`, `chunks`, `jdSummary`, `matchedKeywords`, and `missingKeywords` | Structured resume, source ranges, original and projected scores, newly covered keywords, and skill evidence |
| Planned | `GET /api/analyses/:id` | Owner session | Match score, keyword gaps, evidence, and rewrite suggestions |
| Planned | `POST /api/analyses/:id/export` | Format and approved edits | Downloadable PDF or DOCX |
| Planned | `GET /api/credits` | Account session | Current credit balance |
| Planned | `POST /api/payments/orders` | Account session and credit pack ID | Razorpay checkout order |
| Planned | `POST /api/payments/webhook` | Signed Razorpay event | Event acknowledgement |

The guest session route allows up to 60 requests per IP key per 15 minutes and analysis allows 30. The first valid guest ID at an IP key gets a 24-hour eligibility slot. It belongs to that guest and IP key. Session checks report zero scans while the scan is reserved or after it succeeds. The analysis endpoint returns `409` for a concurrent submission from the same guest and `429` when the allowance is unavailable. A failed or interrupted analysis releases its reservation. IPv6 keys use the rate limiter's default /56 subnet. State resets when the process restarts. Express uses the direct socket IP by default. Deploying behind a reverse proxy will require a trust configuration matching the proxy topology and a shared limiter across instances.

The default analysis response is JSON with a regular HTTP error status if analysis fails. Send `Accept: application/x-ndjson` to receive progress events with the stages `extracting`, `embedding`, and `scoring`. The last line carries the standard JSON response envelope. Errors that occur after streaming begins appear as a failure envelope on the last line.

PDF ingestion works in memory with selectable text. It supports up to 15 pages, 40,000 extracted characters, and 64 chunks. Recognized headings keep chunks within sections. Resumes without recognized headings use overlapping text windows. The API sends the JD to Gemini 3.5 Flash-Lite for structured requirement extraction and sends JD requirements and resume chunks to Gemini Embedding 2. The app does not persist PDFs, extracted text, or scan results.

Exact keyword evidence or a cosine similarity of at least 0.72 counts as a match. A similarity from 0.55 to 0.72 receives half credit and appears as weak coverage. Required skills count three times, responsibilities twice, and preferred skills and domain terms once. Exact terms are deduplicated across categories. Score thresholds are heuristics for this product and do not predict a hiring system's decision.

Tailoring accepts the exact analysis payload for a successful scan. The API keeps a bounded, in-memory fingerprint and baseline score for up to 24 hours. An unavailable or modified scan returns `404`. A concurrent tailoring request for the same scan returns `409`. The route allows 15 requests per IP key per 15 minutes. After a restart, the browser must run a new scan before requesting tailoring again.

The parser preserves job headings, date ranges, project titles, and tech-stack lines as separate source lines. The tailoring service verifies model-proposed quotes against those chunks. A grounding pass checks contextual rewrites against the full resume and the section where each claim belongs. Broader skills can be mentioned separately from the work described in a bullet. Direct claims about a technology used in a job or project require evidence from that entry. The API preserves source metrics and filters unsupported technologies. The projected score measures the generated suggestions before user edits and uses the same rules as the baseline, including counting each requirement once. The reviewed browser draft keeps structured selections and resolved source chunks so original passages outside the review, including education and certifications, remain available for export.

## MongoDB schema plan

| Collection | Fields and indexes |
| --- | --- |
| Users | Unique email or identity-provider subject, account timestamps, credit balance |
| Guest scans | Guest UUID, derived IP key, window expiry, scan reservation and consumption status. Unique slot key and TTL index on expiry |
| Analyses | Owner type and ID, idempotency key, processing status, job text, resume evidence references, match and rewrite results, expiry. Unique owner and idempotency key |
| Credit ledger | User ID, signed credit delta, grant category, unique event or operation key, created timestamp |
| Payment orders | User ID, pack ID, amount, currency, unique Razorpay order ID, unique payment ID when present, status and timestamps |

Update the credit balance and ledger together in MongoDB and reconcile payment events by order and event IDs. Define TTL and deletion policies for uploaded material and analyses before persistence is introduced.

