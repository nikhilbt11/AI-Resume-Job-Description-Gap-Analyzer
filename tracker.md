# Delivery tracker

## Part 1 · Foundation and workspace

- [x] Write the PRD, architecture, and six-part tracker.
- [x] Configure the Express API, TypeScript build, environment sample, and JSON error handling.
- [x] Implement the health endpoint and rate-limited guest session endpoint.
- [x] Configure the Next.js App Router, TypeScript, Tailwind CSS, and environment sample.
- [x] Build PDF selection and drag-and-drop validation, the job description editor, sample loader, and character count.
- [x] Display live API and guest status, preview results, and wire the action's readiness state.
- [x] Verify both dev servers, TypeScript checks, production builds, and the browser and API smoke flows.

## Part 2 · PDF ingestion, chunking, and semantic matching

- [x] Validate multipart uploads and extract PDF text in memory.
- [x] Split resumes into section-aware chunks with an overlapping fallback.
- [x] Extract structured JD requirements and generate Gemini embeddings.
- [x] Calculate baseline ATS alignment, keyword gaps, and matched resume evidence.
- [x] Connect workspace submission, progress, result panels, and guest scan enforcement.
- [x] Verify TypeScript, production builds, PDF extraction, API behavior, and the browser flow with controlled Gemini responses.

## Part 3 · Grounded rewrites, projected scoring, and diff review

- [x] Extract structured resume sections with schema-validated Gemini output.
- [x] Verify original passages and skill evidence, preserving source text when a rewrite cannot be grounded.
- [x] Add `POST /api/tailor` for completed scans and rescore the verified suggestions.
- [x] Add side-by-side and stacked review, inline edits, bulk actions, and skill toggles.
- [x] Keep the reviewed resume and resolved source sections in browser state for export.
- [x] Verify strict TypeScript, production builds, and API and browser flows using controlled provider responses.
- [x] Verify live Gemini analysis and tailoring end to end using a synthetic resume.

## Part 4 · Live preview and document export

- [x] Remove contact headers from tailored summaries and prevent boilerplate skill footers in bullets.
- [x] Add a shared finalized resume payload and validated PDF and DOCX download endpoints.
- [x] Generate single-column files with selectable text, standard headings, and conventional bullets.
- [x] Add the live preview, binary downloads, progress indicators, and error feedback.
- [x] Verify both builds, document integrity, PDF page breaks, and browser downloads with reviewed edits and skills.

## Part 5 · Accounts and credits

- [x] Polish preview, PDF, and DOCX section order, project tech stacks, and certification and bullet parsing.
- [x] Add MongoDB startup and typed User, Scan, and Transaction schemas.
- [x] Add JWT registration, login, profile, and three welcome credits.
- [x] Enforce the guest allowance and retry-safe atomic credit debits after successful tailoring.
- [x] Add account controls and private scan history with review restoration, deletion, and re-export.
- [x] Verify strict TypeScript, production builds, isolated MongoDB behavior, and browser review and downloads with controlled Gemini responses.

## Part 6 · Payments and release

- [x] Add server-owned Razorpay packs, order creation, capture verification, signed webhooks, and private billing history.
- [x] Make webhook and client fulfillment share a retry-safe credit grant.
- [x] Add mobile pricing and checkout, purchase feedback, error retries, and engineering highlights.
- [x] Verify production builds, strict TypeScript, API startup, concurrent fulfillment with local MongoDB, and mobile checkout with a simulated Razorpay response.
- [x] Document retention and the Vercel, Railway, Atlas, and Razorpay setup in [DEPLOYMENT.md](DEPLOYMENT.md).

All six implementation parts are complete. The hosted release checklist includes a Razorpay Test Mode purchase and webhook delivery using the deployment's credentials.

