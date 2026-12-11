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

## Part 4 · Export

- [ ] Export the approved resume as ATS-friendly PDF and DOCX.

## Part 5 · Accounts and credits

- [ ] Add sign-in, MongoDB persistence, three starter credits, and balance display.
- [ ] Implement the credit ledger and retry-safe scan debits.

## Part 6 · Payments and release

- [ ] Add Razorpay credit packs, signature validation, and idempotent credit fulfillment.
- [ ] Complete release verification, retention policy, and deployment setup.

