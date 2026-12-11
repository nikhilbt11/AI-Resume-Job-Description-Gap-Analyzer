# Architecture

## System diagram

```text
Current flow

  Browser (Next.js App Router)
    PDF file and job description in React state
    Guest UUID in browser storage
             |
             | GET /api/health, POST /api/guest/session
             v
  Express API (TypeScript)
    CORS, Helmet, JSON parser, JSON error handler
    In-memory IP request limiter and guest eligibility slots

Planned analysis and account flow

  Next.js workspace
             |
             v
  Express API
    PDF ingestion and extraction -> resume passages
    Resume passages + job requirements -> retrieval with @google/genai
    Retrieved evidence -> gap analysis and grounded rewriting
    Approved edits -> PDF / DOCX export
    Accounts and credit ledger <-> MongoDB via Mongoose
    Credit pack checkout <-> Razorpay -> verified webhook -> credit ledger
```

## Folder structure

```text
frontend/
  app/                     App Router layout, homepage, and global styling
  components/              Workspace and PDF upload
  lib/api.ts               Typed browser API calls and guest ID storage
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
  .env.example
  package.json
  tsconfig.json
```

## Local development

Use Node.js 22 or newer. Open a terminal in each app folder and run `npm ci` and `npm run dev`. The frontend runs at `http://localhost:3000` and the API at `http://localhost:5000`. The default URLs work without local environment files. To override them, copy `backend/.env.example` to `backend/.env` and `frontend/.env.local.example` to `frontend/.env.local`, then restart both servers. Run `npm run typecheck` and `npm run build` in each app to check TypeScript and compile for production.

## API contracts

The backend uses the envelope `{ success: boolean, message: string, data?: unknown }`. Successful responses include `data`. Errors use HTTP status codes and omit `data`.

| Status | Endpoint | Request | Success data |
| --- | --- | --- | --- |
| Implemented | `GET /api/health` | None | `{ status: "ok", uptime: number, timestamp: string }`, with uptime in seconds and timestamp in ISO 8601 |
| Implemented | `POST /api/guest/session` | JSON `{ guestId: string }` with a v4 UUID | `{ guestId: string, scansRemaining: 0 \| 1 }` |
| Planned | `POST /api/analyses` | Multipart PDF, job description, and guest ID or account session | Analysis ID and processing state |
| Planned | `GET /api/analyses/:id` | Owner session | Match score, keyword gaps, evidence, and rewrite suggestions |
| Planned | `POST /api/analyses/:id/export` | Format and approved edits | Downloadable PDF or DOCX |
| Planned | `GET /api/credits` | Account session | Current credit balance |
| Planned | `POST /api/payments/orders` | Account session and credit pack ID | Razorpay checkout order |
| Planned | `POST /api/payments/webhook` | Signed Razorpay event | Event acknowledgement |

The guest route allows up to 60 requests from one IP key per 15 minutes, returning `429` on excess requests. The first valid guest ID at an IP key gets a 24-hour eligibility slot. Later checks for that ID return `1` during the window, and other IDs sharing the key receive `0`. IPv6 keys use the rate limiter's default /56 subnet. The slot belongs to the current process and resets when it restarts. Express uses the direct socket IP by default. Deploying behind a reverse proxy will require a trust configuration matching the proxy topology and a shared limiter across instances.

Guest session checks preserve the allowance. When analysis is added, reserve and debit it server-side with an idempotency key so repeated or concurrent submissions cannot spend it twice.

## MongoDB schema plan

| Collection | Fields and indexes |
| --- | --- |
| Users | Unique email or identity-provider subject, account timestamps, credit balance |
| Guest scans | Guest UUID, derived IP key, window expiry, scan reservation and consumption status. Unique slot key and TTL index on expiry |
| Analyses | Owner type and ID, idempotency key, processing status, job text, resume evidence references, match and rewrite results, expiry. Unique owner and idempotency key |
| Credit ledger | User ID, signed credit delta, grant category, unique event or operation key, created timestamp |
| Payment orders | User ID, pack ID, amount, currency, unique Razorpay order ID, unique payment ID when present, status and timestamps |

Update the credit balance and ledger together in MongoDB and reconcile payment events by order and event IDs. Define TTL and deletion policies for uploaded material and analyses before persistence is introduced.

