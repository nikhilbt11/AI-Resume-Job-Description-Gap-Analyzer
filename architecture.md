# Architecture

## System diagram

```text
Current flow

  Browser (Next.js App Router)
    PDF file, job description, analysis, and reviewed resume draft in React state
    Live paper preview reads the finalized resume payload
    Guest UUID in browser storage
    15-minute access token and account profile in local storage
    30-day HttpOnly refresh cookie on the frontend origin
             |
             | GET /api/health, POST /api/guest/session
             | POST /api/analyze (multipart upload and progress)
             | POST /api/tailor (original scan payload)
             | /api/auth/* via a same-origin Next.js rewrite
             | /api/scans/* (saved scans and reviews)
             | POST /api/export/pdf or /api/export/docx (finalized draft)
             v
  Express API (TypeScript)
    CORS, Helmet, JSON parser, JSON error handler
    In-memory IP request limiter and guest scan reservations
    PDF text extraction -> section-aware chunks
    Gemini -> JD requirements and resume / requirement embeddings
    Cosine similarity + exact keyword evidence -> score and gaps
    Gemini structured proposals -> source checks -> projected coverage
    Approved resume payload -> PDFKit or docx -> file bytes
    Accounts, scan history and debit receipts <-> MongoDB via Mongoose

Payments flow

  Next.js workspace
             |
             v
  Express API
    Razorpay Checkout -> authenticated verification -> shared credit fulfillment
    Razorpay capture event -> signed raw webhook -> shared credit fulfillment
```

## Folder structure

```text
frontend/
  app/                     App Router layout, homepage, and global styling
  components/              Workspace, analysis, review, export preview, and account panels
  lib/                     Typed API calls, result validation, and account and guest state
  .env.local.example
  package.json
  tsconfig.json
  postcss.config.mjs
  next.config.ts

backend/
  contracts/               Type declarations shipped with the API source
  src/
    server.ts              Environment and server startup
    app.ts                 Express setup and health route
    api.ts                 Response types and error handling
    guest.ts               Guest eligibility and rate limiting
    database.ts            MongoDB connection and index readiness
    middleware/            Bearer JWT validation
    models/                User, Scan, and Transaction schemas
    routes/auth.route.ts      Google sign-in, session refresh, logout, and profile
    routes/scans.route.ts     Private history and review drafts
    config/pricing.ts         Server-owned INR credit packs
    routes/payment.route.ts   Orders, confirmation, raw webhook, and billing history
    routes/analyze.route.ts   Multipart ingestion and analysis progress
    routes/tailor.route.ts    Tailoring requests for completed scans
    routes/export.route.ts    Finalized resume validation and binary download
    scan-registry.ts        Temporary scan fingerprint and baseline score
    services/parser.service.ts    PDF text extraction and section chunking
    services/rag.service.ts       Gemini requirements, embeddings, and scoring
    services/tailor.service.ts    Grounded structured extraction and rewriting
    services/export.service.ts    Single-column PDF and DOCX layout
    services/scan-persistence.ts Durable scan results and atomic wallet debits
    services/payment.service.ts  Capture validation and atomic wallet grants
  .env.example
  package.json
  tsconfig.json

shared/                    Stable frontend entry points for the backend contracts
```

## Local development

Use Node.js 22.3 or newer. Run `npm ci` and `npm run dev` from each app folder. The frontend runs at `http://localhost:3000` and the API at `http://localhost:5000`. Copy `backend/.env.example` to `backend/.env` and fill in the server credentials. Set `DEV_BYPASS_LIMIT=true` in local development only if you want to repeat scans without debits. To override the frontend API URL, use `frontend/.env.local`. Restart each app after changing its environment. Run `npm run typecheck`, `npm run build`, and `npm start` in each app to check and run production builds. See [DEPLOYMENT.md](DEPLOYMENT.md) for hosting and webhook configuration.

## API contracts

Set `MONGODB_URI` and a random `JWT_SECRET` of at least 32 bytes in the backend environment to enable accounts. Use `DEV_BYPASS_LIMIT=false` when testing real guest quotas or credit debits locally.

JSON responses use the envelope `{ success: boolean, message: string, data?: unknown, code?: string }`. Successful JSON responses include `data`. Errors use HTTP status codes and omit `data`. Successful exports return attachment bytes.

| Status | Endpoint | Request | Success data |
| --- | --- | --- | --- |
| Implemented | `GET /api/health` | None | `{ status: "ok", uptime: number, timestamp: string }`, with uptime in seconds and timestamp in ISO 8601 |
| Implemented | `POST /api/guest/session` | JSON `{ guestId: string }` with a v4 UUID | `{ guestId: string, scansRemaining: 0 \| 1, bypassLimit?: true }` |
| Implemented | `POST /api/analyze` | Multipart fields `resume` (PDF up to 5 MB), `jdText` (50–20,000 trimmed characters), and `guestId` (v4 UUID) or account bearer token | Scan ID, role title, 0–100 baseline score, keyword evidence and gaps, resume chunks, and JD summary |
| Implemented | `POST /api/tailor` | JSON with the original `scanId`, `chunks`, `jdSummary`, `matchedKeywords`, and `missingKeywords` | Structured resume, evidence, projected score, and optional saved scan ID and live credits |
| Retired | `POST /api/auth/register` or `POST /api/auth/login` | Legacy endpoints | `410 Gone` with Google sign-in guidance |
| Implemented | `POST /api/auth/google` | JSON Google ID token, plus an existing ResumeGap bearer token for session-based linking | 15-minute access token and profile, with a 30-day refresh cookie |
| Implemented | `POST /api/auth/google/callback` | Google OAuth authorization code from `/login/callback` | Exchanges the code, sets the refresh cookie, and returns the access token and profile |
| Implemented | `POST /api/auth/refresh` | `rg_refresh_token` cookie | Fresh access token and current profile and credits |
| Implemented | `POST /api/auth/logout` | `rg_refresh_token` cookie when available | Revokes the refresh session and clears its cookie |
| Implemented | `GET /api/auth/me` | Account bearer token | User profile and live credit balance |
| Implemented | `GET /api/scans` | Account bearer token | Owner's completed scans, newest first |
| Implemented | `GET /api/scans/:id` | Account bearer token | Full analysis, tailored resume, and saved review |
| Implemented | `PATCH /api/scans/:id/review` | Account bearer token, decisions and selected skills | Review saved |
| Implemented | `PATCH /api/scans/:id` | Account bearer token and finalized resume payload | Studio draft saved |
| Implemented | `DELETE /api/scans/:id` | Account bearer token | Scan deleted |
| Implemented | `POST /api/export/pdf` | JSON finalized resume payload | `Tailored_Resume.pdf` with `application/pdf` |
| Implemented | `POST /api/export/docx` | JSON finalized resume payload | `Tailored_Resume.docx` with the Word MIME type |
| Implemented | `POST /api/export/estimate` | Finalized resume, job requirements, and optional last Role Fit score | PDF page count and provisional ATS score |
| Implemented | `GET /api/payments/packs` | None | Available INR packs with prices in paise |
| Implemented | `POST /api/payments/create-order` | Account bearer token and pack ID | Stored order ID, server price, currency, pack, and public key ID |
| Implemented | `POST /api/payments/verify` | Account bearer token and signed Razorpay order and payment IDs | Live credit balance after capture confirmation |
| Implemented | `POST /api/payments/webhook` | Raw JSON bytes and Razorpay HMAC signature | Acknowledgement of the event |
| Implemented | `GET /api/payments/history` | Account bearer token | Owner’s credit purchases, newest first |

The guest session route allows up to 60 requests per IP key per 15 minutes and analysis allows 30. The first valid guest ID at an IP key gets a 24-hour eligibility slot. A successful tailoring response consumes the slot. A concurrent guest submission returns `409`. An exhausted allowance returns `403 GUEST_LIMIT_REACHED`. An account with no credits receives `402 INSUFFICIENT_CREDITS`. IPv6 keys use the default /56 subnet. Guest state resets when the process restarts. Express uses the direct socket IP. A multi-instance deployment behind a reverse proxy requires a shared limiter and proxy trust settings that match the deployment.

The default analysis response is JSON with a regular HTTP error status if analysis fails. Send `Accept: application/x-ndjson` to receive progress events with the stages `extracting`, `embedding`, and `scoring`. The last line carries the standard JSON response envelope. Errors that occur after streaming begins appear as a failure envelope on the last line.

PDF ingestion works in memory with selectable text. It supports up to 15 pages, 40,000 extracted characters, and 64 chunks. Recognized headings keep chunks within sections. Resumes without recognized headings use overlapping text windows. The API sends the JD to Gemini 3.5 Flash-Lite for structured requirement extraction and sends JD requirements and resume chunks to Gemini Embedding 2. Account history stores extracted evidence and generated results for completed scans. Uploaded PDFs and guest scans stay in memory.

The ResumeGap ATS audit weights Hard Skills (35%), Role Fit (20%), Experience Proof (15%), Title Match (10%), Impact & Verbs (10%), and ATS Hygiene (10%). The seventh layer lists required skills with zero positive evidence. It adds no separate weight. Required skill terms count twice in Hard Skills, and equivalent aliases are deduplicated. Job responsibilities feed the Role Fit embeddings only. Baseline and projected results share the same scorer and JD requirements. The app estimates alignment using its own rubric. [Jobscan's published searchability and resume checks](https://www.jobscan.co/jobscan-tutorial)

Tailoring accepts the exact analysis payload for a successful scan. The API keeps a bounded, in-memory fingerprint and baseline score for up to 24 hours. An unavailable or modified scan returns `404`. A concurrent tailoring request for the same scan returns `409`. The route allows 15 requests per IP key per 15 minutes. Saved results can be replayed after a restart. Analyses that have never reached tailoring expire when the process restarts.

The parser preserves job headings, date ranges, project titles, and tech-stack lines as separate source lines. The tailoring service verifies model-proposed quotes against those chunks. A grounding pass checks contextual rewrites against the full resume and the section where each claim belongs. Broader skills can be mentioned separately from the work described in a bullet. Direct claims about a technology used in a job or project require evidence from that entry. The API preserves source metrics and filters unsupported technologies. The projected score measures the generated suggestions before user edits and uses the same rules as the baseline, including counting each requirement once. The reviewed browser draft keeps structured selections and resolved source chunks so original passages outside the review, including education and certifications, remain available for export.

The Resume Studio starts from the reviewed draft and stores saved canvas edits separately from the AI review. The canvas and downloads share the finalized payload, typography sizes, accent palette, and section order. PDF and DOCX use single-column A4 layouts, standard section headings, explicit hanging-indent bullets, and clickable profile links. The page estimate uses the PDF renderer. The live ATS estimate rescores the visible draft using the last Role Fit result and does not call Gemini on each edit. Word handles final wrapping and pagination on the viewer's system. PDF uses Helvetica, Carlito, or Times Roman for the selected font family. Carlito is metrically compatible with Calibri. [Fontsource Carlito notes](https://fontsource.org/fonts/carlito/about)

## MongoDB schemas

| Collection | Fields and indexes |
| --- | --- |
| Users | Unique normalized email and Google subject, name, profile avatar, credit balance, scan count, debit receipts, and creation time |
| Scans | Unique analysis UUID, owner, analysis fingerprint, job text, source evidence, ATS scores, tailored result, review draft, and completion state. Indexed by owner, state, and creation time |
| Transactions | Owner, unique Razorpay order ID, unique payment ID when present, amount in INR, credits, status, and creation time |

A completed tailoring result is staged before the wallet debit. The conditional wallet update decrements the balance and records a receipt in the same MongoDB write. Retrying a scan or opening history can recover a result whose receipt was written before the scan was marked complete. Deleting a scan removes its saved content. Accounts use 24-hour bearer tokens and browser logout clears the local session.

Registration blocks known disposable email domains. Gmail and Googlemail aliases share one canonical mailbox. Startup backfills historical mailboxes for uniqueness and preserves existing login addresses and balances. New welcome grants reserve one of two slots per IP key and, when supplied, one of two slots per browser device ID. MongoDB enforces both reservations during the account insert. An IPv6 address uses its /56 subnet as the IP key. An exhausted slot set still permits a zero-credit account. The browser identifier comes from local storage, and the IP check also applies when that identifier is unavailable.

Google Sign-In verifies the ID token and its audience server-side and identifies returning users by Google subject. Existing accounts keep their balance and history. Matching Gmail and Google Workspace accounts link using verified Google claims. For other legacy email domains, an active ResumeGap session can use **Link Google account** from the account menu. Google does not attest to ongoing ownership of a third-party mailbox. [Google ID token guidance](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

Razorpay fulfillment binds its captured payment ID to the original local order. A unique index prevents one payment from being reused for another order. Both confirmation paths update the wallet and record the order’s grant receipt in one conditional write on the User document. They then mark the Transaction paid. If a process stops between those writes, the next confirmation finishes the history update using the existing receipt.

