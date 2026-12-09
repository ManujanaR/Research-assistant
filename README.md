# Research Assistant

A full-stack research assistant application designed for researchers, scientists, and engineers. Upload one to five academic papers per workspace, receive per-paper structured summaries, inspect publication and reporting signals, inspect documents via an integrated PDF viewer, export single-paper or workspace reports to Microsoft Word (`.docx`), and converse through an interactive natural-language chat interface grounded in the selected papers with document- and page-level citations.

[![Specification](https://img.shields.io/badge/Docs-Specification-blue)](docs/spec.md)
[![Architecture Design](https://img.shields.io/badge/Docs-Architecture%20Design-green)](docs/design.md)
[![Multi-Section Retrieval Spec](https://img.shields.io/badge/Docs-Multi--Section%20Retrieval%20Spec-purple)](docs/specs/multi_section_retrieval.md)

> 📖 **Comprehensive Documentation**:
> - [**System Specification & Acceptance Criteria**](docs/spec.md): Complete functional specifications, API contracts, RAG grounding constraints, authentication rules, and acceptance criteria.
> - [**Architecture & UI Design Guide**](docs/design.md): Consolidated design system, component hierarchy, KaTeX math notation architecture, security boundaries, universal multilingual policy, and AWS/Docker deployment topologies.
> - [**Multi-Section Retrieval Specification**](docs/specs/multi_section_retrieval.md): Specification for cross-section comparative inquiry, structured classification flags, and dual-pass retrieval pipelines.

---

## Application Preview

### Desktop View
The responsive 3-column desktop workspace integrates the **Source & Ingestion** panel (left), the **Paper Q&A Chat** with suggestion chips (center), and the **Structured 5-Section Summary** with KaTeX support (right).

![Research Assistant - Desktop View](docs/screenshots/desktop-view.png)

### Mobile View
A touch-friendly mobile interface with clean bottom navigation tabs (**Source**, **Chat**, **Summary**) optimized for mobile viewports.

<p align="center">
  <img src="docs/screenshots/mobile-view.png" alt="Research Assistant - Mobile View" width="360" />
</p>

---

## Functional Requirements

1. **Document Upload**: Users can upload a single research paper (at once) in PDF format.
2. **Structured Summary Generation**:
   - On upload, automatically generate a summary with the following 5 sections:
     - *Title & Authors and Abstract*
     - *Problem Statement*
     - *Methodology*
     - *Key Results*
     - *Conclusion*
   - Display the summary in an interactive, readable format.
3. **Question Answering Chatbot**:
   - Enable users to ask natural-language questions about the uploaded paper, fully grounded in the document content via RAG flows with citations.

### Workspace usage

- Upload 1–5 papers. Click a paper name for its individual summary; use **View PDF** beside any paper or the viewer's **Paper to view** selector to read each original.
- Check the papers that chat and export should use; unrelated papers may remain unchecked in the same workspace.
- A workspace has one continuous chat transcript. Adding papers or changing checkboxes keeps all earlier Q&A visible and saved in History. Each answer retains its original paper scope and citations; answers from a different selection are labelled. New questions use the currently checked papers, and history involving unchecked papers is excluded from the model context. Resetting or restoring another workspace cancels the old stream.
- Use **Reader** mode for explanation, summary, and comparison, or **Author** mode for grounded critique and improvement suggestions.
- Export the selected scope and relevant conversation as an editable Word report. Signed-in workspaces autosave and can be restored from **History** after reopening the app.
- Original PDFs are saved privately on the backend, so viewing also works after logout/login, browser closure, or restoring History. Identical uploads share one stored copy, while every uploading account has its own access permissions. Removing a paper from a workspace or deleting History keeps the library and other accounts' access intact.
- Papers uploaded before original-PDF storage was introduced need one re-upload of the **same PDF** to restore viewing; their summaries and chats remain usable. Missing originals show a clear message, and transient failures offer **Retry PDF**.

Set backend `PDF_STORAGE_DIR` (default `backend/data/pdfs`) to durable private storage and include it with the database/index in backups. On the current EC2 deployment, the backend-relative directory survives pulls and service restarts; container or replacement-server deployments need a persistent volume. Do not configure a public web-server alias for this directory. PDFs are served through an authenticated, ownership-checked endpoint with `Cache-Control: private, no-store`; they are not placed in the PWA offline cache. The browser holds only the currently viewed PDF blob and releases it on switching, closing, or logout.

### Private S3 PDF storage on EC2

S3 is optional; existing deployments remain on local storage until explicitly enabled. The backend uses `boto3` and the attached EC2 instance role. Keep the bucket private with Block Public Access enabled and ACLs disabled. Grant the role `s3:PutObject` and `s3:GetObject` on `arn:aws:s3:::YOUR-BUCKET/pdfs/*`, plus `s3:ListBucket` restricted to the `pdfs/` prefix for missing-file checks and administration. No permanent AWS access keys, public bucket policy, browser CORS changes, or frontend configuration are needed.

The authenticated PDF endpoint streams S3 data through the backend, retaining ownership checks, private/no-store headers and single byte-range support. New S3 uploads are encrypted with SSE-S3, include SHA-256 checksums, and use conditional writes so the same hash cannot overwrite an existing object. S3 write errors fail the upload clearly rather than growing local disk silently. Reads may fall back to retained local originals during migration or outages. SQLite, ChromaDB, summaries and chats remain on EC2; moving PDFs alone does not remove their storage needs. S3 storage/requests still incur AWS charges.

After deploying the updated code and installing `backend/requirements.txt`, use this rollout on EC2:

1. Open the backend folder and activate its existing environment:

   ```bash
   cd /www/wwwroot/Research-assistant/backend
   source venv/bin/activate
   ```

2. Edit `backend/.env` with your actual bucket and region. Initially keep the running app local:

   ```dotenv
   PDF_STORAGE_BACKEND=local
   PDF_STORAGE_DIR=data/pdfs
   S3_PDF_BUCKET=manujana-research-pdfs-prod-2026
   AWS_REGION=ap-southeast-2
   ```

   Do not change existing authentication or LLM secrets. If systemd supplies these variables, update its configuration too; process environment overrides `.env`.

3. Inspect the originals without making any AWS calls:

   ```bash
   python -m scripts.migrate_pdfs_to_s3
   ```

4. Change `PDF_STORAGE_BACKEND=s3` and restart `research-backend`. New accepted uploads now go only to S3; older originals remain readable locally. Then copy and verify the old files:

   ```bash
   sudo systemctl restart research-backend
   python -m scripts.migrate_pdfs_to_s3 --apply
   python -m scripts.migrate_pdfs_to_s3 --verify-only
   ```

   Wait for the service restart to finish before copying so old workers are no longer accepting local writes. The copy command is safe to rerun and checks downloaded bytes against each hash. Any failure returns a nonzero exit code. A missing local directory is an error; an empty directory reports zero files explicitly. Neither command deletes local files or changes account ownership, History, chats or summaries.

5. Upload a new paper and restore a saved workspace to test PDF viewing. Review service logs for any local-fallback warnings. Keep local originals until the verification reports no failures and the live S3 path works. Local cleanup is a separate reviewed step; do not delete the directory as part of deployment. Retain appropriate backups. Switching back to `local` only works for files still present locally; S3-only new uploads are not automatically downloaded for rollback.

---

## Key Features

- **Single PDF Upload & Ingestion**: Fast PDF parsing via PyMuPDF with SHA-256 deduplication, 20MB limit, and automatic OCR fallback for scanned documents.
- **Structured 5-Section Summary**: Generates *Title/Abstract*, *Problem*, *Methodology*, *Results*, and *Conclusion* with strict Pydantic validation and persistent disk caching.
- **Cross-Section Comparison & Dual-Pass Retrieval**: Answers comparative queries (e.g. Abstract vs. Results) using structured intent classification and dual-pass chunk retrieval.
- **Bounded Multi-Agent Analysis**: Complex comparison and multi-paper questions pass through coordinator, analyst, and evidence-verifier roles before the final streamed answer; ordinary questions keep the faster single-pass RAG path.
- **Claim–Evidence Verification**: Grounded answers receive a post-generation support check that maps material claims back to server-validated paper and page provenance and flags partial or unsupported claims.
- **Searchable Research History**: Workspaces autosave papers, selection, persona, conversations, citations, and evidence checks; restore, rename, or permanently remove their saved workspace state from History after signing in. Deleting History does not delete the underlying paper library.
- **Literature Review Matrix in Export**: DOCX reports include a comparison of problem, methodology, data, baselines, metrics, results, limitations, and reproducibility across the workspace papers.
- **Operational Guardrails**: Bounded agent calls, per-user generation limits, model-aware matrix caching, and privacy-safe latency/token metrics control cost without logging paper or chat content.
- **Interactive Persona Modes**: **Reader Mode** stays strictly evidence-based, while **Author Mode** separates explicit limitations from clearly labeled, document-grounded critique and requirements gaps.
- **Multi-Paper Workspaces**: Upload 1–5 papers, select the exact chat scope, compare related or unrelated work safely, and retain paper identity in every citation and workspace export.
- **Editable Word Export (`.docx`)**: One-click A4 literature-review reports with readable paper sections, metadata tables, structured summaries, scoped Q&A transcripts, citations, and numbered pages.
- **Publication & Reporting Signals**: Source-labelled identity, publication updates, citations, and reporting evidence from academic registries.
- **Built-in PDF Viewer**: Side-by-side reading of the original paper in a responsive drawer with automated memory cleanup.
- **KaTeX Math Notation**: Native inline (`\(...\)`) and display block (`\[...\]`) LaTeX rendering across summary cards and chat messages.
- **Strict Content Security**: Zero stored XSS via safe markdown rendering without raw HTML execution.
- **Universal Multilingual Q&A**: Answers in official native script, preserving English technical terms, with immutable fallback for ungrounded questions.
- **Smart Intent Classification**: Distinguishes casual day-to-day chat, greetings, and off-topic trivia from paper inquiries, responding naturally without unnecessary vector searches or hallucinated citations.
- **Natural-Language RAG Chat**: Context-aware query rewriting, cosine-distance filtered retrieval, and collapsible page-level citations.
- **Authentication & Research Profiles**: Two-step onboarding collects a display name plus optional role, institution, research interests, and preferred response language. Secure email/password login uses JWT in HttpOnly cookies, with documents and chats scoped to each user in SQLite.
- **Installable Mobile Web App**: A PWA manifest, Android and Apple icons, safe-area layout, guided installation, update notices, and a privacy-safe offline screen provide an app-like experience while keeping PDFs, chats, summaries, API responses, and authentication data out of the service-worker cache.
- **Crash & Restart Resilience**: Persistent disk-backed summaries and ChromaDB vector collections enable instant session recovery after server restarts.

---

## Publication & Reporting Signals

Verification runs in the background, showing partial results as registries finish. Crossref checks publication identity and recorded updates; OpenAlex adds indexing, citation and open-access context; Semantic Scholar adds source-labelled citation evidence; OpenAIRE adds repository and research-resource relationships; CORE adds repository records. The card and Word reports show dated evidence instead of a composite credibility score.

The **Publication signals** card separates publication details, provider citation counts, and labelled reporting checks. Citation dates are grouped only when checks fall on the same day. **Verification details** shows a compact summary for each registry; long titles, authors, identifiers and supporting evidence are under **Publication metadata**. Corrections, retractions and matching conflicts remain visible even with details closed. Metadata entities are decoded as plain text, and a full title-term match is not presented as a research-quality percentage.

DOI lookups take priority. When no DOI is available, strict full-title agreement and available author/year checks are required. A validated DOI discovered by a later registry triggers one bounded backfill pass for earlier title misses/conflicts. Conflicting candidates are displayed as warnings and never counted as matched evidence. Citation counts remain separate by provider. Corrections are distinguished from retractions. No recorded update is not proof of absence.

Set optional backend `OPENALEX_API_KEY` for additional capacity. `SEMANTIC_SCHOLAR_API_KEY` and `CORE_API_KEY` enable those integrations; without keys they show **Not configured**, not a negative judgment. Crossref and OpenAIRE use public endpoints. API access remains subject to each provider's current terms and quotas. The app identifies itself with its service User-Agent; it does not send contact email. Production operators should arrange appropriate registry access for their traffic.

Only title/DOI search data leaves the app for these checks; no PDF, abstract, chunks, chat, account identity or workspace data is transmitted. Returned full text is discarded and record links are never fetched. Responses/misses are cached for 24 hours, requests time out after five seconds, retries are bounded, and rate limits/repeated failures trigger cooldowns. Pacing/circuit state is per backend worker; multi-worker deployments must coordinate limits before scaling.

Existing saved checks remain readable without a database migration. Re-upload a paper to refresh an older snapshot. Missing records mean **not verified**, not untrustworthy. Registry metadata and local reporting detection cannot establish scientific correctness. Legacy numeric API fields remain for compatibility and are not displayed as a reliability measure.

## Tech Stack

- **Backend**:
  - Python 3.12 (asyncio, FastAPI)
  - PyMuPDF (`fitz`) for PDF text parsing & OCRmyPDF (`ocrmypdf` + Tesseract) for scanned documents
  - ChromaDB for persistent vector storage and cosine similarity search
  - OpenAI Python SDK (`gpt-4o`, `gpt-4o-mini`, `text-embedding-3-small`)
  - `python-docx` for structured Word report generation
  - `httpx` for async OpenAlex API client integration
  - SQLAlchemy & SQLite for relational user management and document ownership
  - Pydantic v2 & Pydantic Settings
- **Frontend**:
  - Next.js 15 (App Router)
  - React 19 & TypeScript 5.7+
  - Tailwind CSS 3.4 & Lucide Icons
  - KaTeX for LaTeX mathematical typesetting
  - Vitest & React Testing Library

---

## Getting Started

### 1. Prerequisites

- **Python**: 3.12
- **Node.js**: 20.9 or later
  # Testing OCR & Scanned PDFs

  The application provides automated fallback to OCRmyPDF when an uploaded PDF does not contain an extractable text layer.

  To test OCR handling before uploading real papers:
- **OCR Dependencies (Tesseract OCR & Ghostscript)**:
  `ocrmypdf` (in `backend/requirements.txt`) processes scanned/image-only PDFs (standard digital PDFs do not require OCR):
  - **Ubuntu / Debian**: `sudo apt-get install -y tesseract-ocr ghostscript`
  - **Fedora / RHEL**: `sudo dnf install -y tesseract ghostscript`
  - **macOS**: `brew install tesseract ghostscript`
  - **Windows**: `winget install UB-Mannheim.TesseractOCR ArtifexSoftware.Ghostscript` (or use WSL2)
- **OpenAI API Key**: Required for live summarization, query classification, and chat answering. (All test suites run completely offline with mocked providers.)

---

### 2. Backend Setup

From the repository root:

```bash
cd backend

# Create and activate virtual environment
python3 -m venv venv
source venv/bin/activate

# Install dependencies (includes ocrmypdf, pymupdf, chromadb, fastapi)
pip install -r requirements.txt

# Configure environment variables
cp .env.example .env
# Edit .env and supply your OPENAI_API_KEY

# Start backend dev server
uvicorn app.main:app --reload --port 8000
```

Verify backend health at [http://localhost:8000/health](http://localhost:8000/health) (`{"status":"ok"}`).

---

### 3. Frontend Setup

In a separate terminal from the repository root:

```bash
cd frontend

# Install dependencies
npm ci

# Configure environment variables
cp .env.local.example .env.local

# Start frontend dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Install on a phone

- **Android Chrome / Samsung Internet**: Open the header **More** menu and choose **Install app**. If the browser does not offer a native prompt, use its **Install app** or **Add to Home screen** menu item.
- **iPhone / iPad**: Open the site in Safari, choose **Share → Add to Home Screen**, and enable **Open as Web App** when offered.
- Older or unsupported browsers may create a home-screen shortcut instead. Research features require a network connection; the offline cache contains only public application assets and the offline notice.

---

## Testing & Quality Assurance

Automated CI/CD is configured with **GitHub Actions** to run tests and type checks on every commit before deployment to **AWS** hosting (EC2). Both the backend and frontend include comprehensive automated test suites that run without requiring live network access or paid API keys.

### Backend Verification

Run from `backend/`:

```bash
cd backend

# Run the full unit, integration, and smoke test suite
pytest -v

# Run linting
ruff check .

# Run format check
ruff format --check .
```

### Frontend Verification

Run from `frontend/`:

```bash
cd frontend

# Run unit and component tests (118 passed tests across Markdown, KaTeX, Auth, and UI suites)
npm test

# Linting
npm run lint

# Strict TypeScript type check
npx tsc --noEmit

# Production build test
npm run build
```

---

## Known Considerations

- **Single-Process SQLite**: User records, document ownership, and login limiting are optimized for one backend process. Use shared database and rate-limit storage before adding workers or instances.

- **Scanned PDFs & OCR**: Scanned PDFs are processed with OCRmyPDF. Accuracy depends on scan quality and image resolution. OCR processing is naturally slower than native vector text extraction.

### Optional web research

Set `WEB_SEARCH_ENABLED=true` in `backend/.env` and configure
`WEB_SEARCH_MODEL` (default `gpt-4.1`) with a model and API endpoint supporting
OpenAI Responses API web search. This uses the backend's existing OpenAI key and
base URL; compatible chat proxies may not support this tool. Search incurs provider
usage charges and uses the existing per-user generation rate limit and timeout.

After uploading a paper, select **Search the web** to enhance paper Q&A. The
existing classifier resolves follow-ups using selected paper titles and the last
three conversation turns. Its rewritten query is reused for web search without
an additional query-generation call. Only that query is sent to
web search; document passages and full chat history are excluded. Previous answers
help identify the topic but are never treated as evidence. Paper and web findings
are combined in one streamed answer with separate sections, PDF page citations,
and web links retained in history and exports. Combined answers do not receive
paper-only verification badges. If search is disabled, fails, or provides no usable
citations, paper Q&A continues with “Web search didn’t return usable sources.”
The browser sends only the last six history messages, bounded to 4,000 characters
each, so long previous answers do not block follow-up requests. Search adds latency
before streaming starts. Each enhanced question allows at most one web tool call,
with a compact evidence digest capped at 800 output tokens and three web references.
Keep Search the web off for paper-only questions to avoid search usage. Citations
show provenance, not guaranteed accuracy.

The Sources sidebar uses one **Add another paper** button below the workspace paper list (up to five papers). **Convert other files** remains available before and after upload and opens iLovePDF in a new tab.

The chat composer keeps Reader/Author modes and mode-specific suggestions. Its input grows to five lines on desktop or four on mobile, then scrolls internally. Desktop Enter sends (Shift+Enter adds a line); below the desktop breakpoint Enter adds a line and the Send button submits. Search status appears below the input, with details under Help and a character count from 1,800 characters.

### Voice questions and spoken answers

Tap the microphone beside the chat input to dictate in your browser's language.
Speak, then pause for three seconds: recording ends and the transcript sends
automatically, with no second countdown or microphone tap. Each recognition update
restarts the silence timer. Editing, choosing a suggestion, or Cancel auto-send
stops recording and cancels submission. Send submits immediately, while Cancel
recording restores the draft from before recording. Empty, interrupted and over-limit transcripts do not auto-submit.
Switching papers/modes, hiding the browser tab or leaving the workspace cancels
pending auto-send. Typed questions still use the normal Send workflow.

Only completed answers to voice questions are spoken automatically. A single
**Speak / Stop speaking** control allows replay or interruption; typed questions
remain silent unless a voice answer is replayed. The app automatically chooses a
compatible local voice first, then a compatible online voice. Online voices are
enabled by default, with no voice selector or checkbox in the composer. Help
explains that online playback may transmit answer text, including paper details,
to the browser's speech provider. No raw PDFs or conversation history are attached.

If playback is blocked, Speak allows a user-initiated retry. If no compatible voice
is available, Speak is disabled and a short message explains the problem. The voice
list updates when browser voices become available. URLs and numeric citation markers
are omitted from speech; citations stay visible in chat and exports. The app adds
no OpenAI speech API calls and does not upload or retain microphone audio on its
backend. Browser recognition may send microphone audio to the browser vendor and
is not guaranteed offline. Ordinary chat and optional web research still incur
their existing usage.
Speech recognition requires a supported browser and microphone permission, and
production must use HTTPS. Unsupported browsers retain normal typed chat. Recognition
and available voices vary by browser, device and language; test real mobile devices
before relying on hands-free playback. Silence timing uses recognition updates,
which can lag behind speech; it is not acoustic silence detection. The microphone
stays off during answer generation and playback; tap once for the next question.

### Desktop panel widths

Drag either border between Sources, Chat and Summary to resize the side panels.
The cursor changes to a column resize cursor over the invisible grab area; no
resize buttons are shown. Chat keeps at least 360px, Sources at least 240px and
Summary at least 280px. Widths are saved in browser storage and constrained when
the window gets narrower. Double-click a divider to reset its panel, or focus it
with Tab and use Left/Right arrows to resize (Home resets). Mobile tabs are unchanged.

### Older phone compatibility

The frontend build explicitly targets Safari/iOS 15+ as well as current browsers.
Older Safari speech initialization does not require EventTarget methods, and voice
submission falls back when requestSubmit is unavailable. Unsupported or failing
speech APIs preserve typed chat. Local storage and service-worker cache failures
must not prevent online use. The installed app checks the worker without its HTTP
cache; close and reopen installed windows to let an updated worker activate, or
use Update now when offered. Static assets retain offline caching.

Textbox heights use pixel limits and the app provides older viewport-height
fallbacks. Desktop resizing stays out of the mobile tab layout. iOS versions below
15 and physical iPhone/Android playback remain unverified; microphone permissions,
recognition support, installed mode, and autoplay policies vary by device. When
automatic playback is blocked, use Speak. No additional paid API or dependency
is introduced by these compatibility changes.
