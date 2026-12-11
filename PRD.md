# Resume Gap

Resume Gap is an AI resume and job description gap analyzer for applicants who want to tailor an existing resume to a specific role. Users provide a PDF resume and a job description, review the evidence behind the match, and export a tailored document.

## Target users

- Job seekers comparing their resume with several relevant postings.
- Career changers translating transferable experience into a role's terminology.
- Early-career applicants looking for targeted feedback on an existing resume.

## Product requirements

| Feature | Expected behavior |
| --- | --- |
| Guest Mode | An eligible guest gets one free scan. Show the remaining scan in the workspace and recheck eligibility on the server when submitting. |
| Registered accounts | Eligible signups receive three welcome credits. Registration caps welcome grants at two per IP key and browser device ID. A completed scan costs one credit. Show the balance before submission and prevent duplicate debits on retry. |
| Scan history | Let signed-in users reopen a completed analysis, resume their saved review, export their draft, or delete the saved scan. |
| RAG keyword gap analysis | Retrieve relevant resume passages for each job requirement using semantic matching. Report an estimated ATS alignment score and highlight terms missing or weakly supported by the resume. Link supported claims to the source passages. |
| Bullet rewriting | Suggest clearer wording using the applicant's source experience. Preserve employers, roles, dates, skills, credentials, responsibilities, and metrics supported by the resume. Flag unsupported requirements for review and show before-and-after bullets with source references. |
| PDF and DOCX export | Export user-approved edits with selectable text, standard headings, and a clean single-column layout. Preserve the applicant's contact and experience details. |
| Razorpay credit packs | Let signed-in users buy additional credits. Grant credits after verified payment and record each purchase once. |

An ATS score is an estimate of alignment with the supplied job description. Users decide which suggestions to accept. The app sends job descriptions and extracted resume passages to Gemini when users start a scan. Uploaded PDF files are processed in memory. Signed-in scans save the job description, extracted resume evidence, analysis, and review draft to the user's private history. Guest results remain transient.

## Part 1 acceptance criteria

- A visitor can select or drop a single PDF up to 5 MB, paste a job description, or load the built-in sample and see its character count.
- The workspace displays live API connectivity and guest eligibility. The action becomes ready when the API confirms a free scan and both inputs are present.
- The action shows that analysis is coming in a later update. Resume files remain in browser memory and the preview contains no sample scores or invented resume claims.

