# AGENTS.md

Instructions for AI coding agents working in this repository. Read this fully before making changes.

## Project overview

Research Assistant: a full-stack web app where a user uploads one research paper (PDF), receives a structured summary, and asks natural-language questions about it through a chat interface (RAG or full-context Q&A). Due November 10, 2026.

Core requirements, in priority order:
1. Single PDF upload per session.
2. Structured summary with five sections: Title & Authors & Abstract, Problem Statement, Methodology, Key Results, Conclusion. Rendered readably in the UI.
3. Question-answering chat over the uploaded paper, with answers grounded in the paper.

Extras are welcome but must not compromise the core. Do not start extras until the core works end to end.

## Tech stack

- Frontend: Next.js (React) with TypeScript and Tailwind CSS.
- Backend: FastAPI (Python 3.12), fully async for file handling and LLM streaming.
- PDF parsing: PyMuPDF (`fitz`). Do not switch to Marker unless extraction quality is demonstrably poor on test papers.
- LLM provider: OpenAI (GPT-4o) or Anthropic (Claude Sonnet). Read the key from environment variables only.
- Structured output: Pydantic models for the summary schema.
- Retrieval: ChromaDB for vector storage if RAG is used. Full-context mode (whole paper text in the prompt) is an acceptable alternative for papers under roughly 30 pages.
- Orchestration (optional): LangChain or LlamaIndex. Prefer plain code if it stays simple.

## Repository layout

```
/
├── AGENTS.md
├── README.md
├── docs/
│   ├── spec.md                # Detailed application specification
│   └── design.md              # Architectural & UI design decisions
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app, router registration, CORS
│   │   ├── api/               # Route modules: upload, summary, chat
│   │   ├── services/          # pdf_parser.py, summarizer.py, qa.py, cache.py
│   │   ├── schemas/           # Pydantic models (SummarySchema, ChatRequest, etc.)
│   │   └── core/config.py     # Settings loaded from env
│   ├── tests/
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── app/                   # Next.js app router pages
    ├── components/            # UploadZone, SummaryView, ChatPanel, SourceCard
    ├── lib/api.ts             # Typed API client for the backend
    ├── package.json
    └── .env.local.example
```

Keep this layout unless there is a clear reason to change it. If you change it, update this file in the same commit.

## Commands

Backend (run from `backend/`):
- Install: `pip install -r requirements.txt`
- Dev server: `uvicorn app.main:app --reload --port 8000`
- Tests: `pytest`
- Lint and format: `ruff check . && ruff format .`

Frontend (run from `frontend/`):
- Install: `npm install`
- Dev server: `npm run dev`
- Build: `npm run build`
- Lint: `npm run lint`
- Type check: `npx tsc --noEmit`

Run the type check, lint, and relevant tests before reporting a task as done.

## Environment variables

Never hardcode secrets. Keys live in `.env` files that are git-ignored.

Backend (`backend/.env`):
- `LLM_PROVIDER` (`openai` or `anthropic`)
- `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`
- `MODEL_NAME` (for example `gpt-4o` or `claude-sonnet-4-5`)
- `MAX_UPLOAD_MB` (default 20)
- `CORS_ORIGINS` (default `http://localhost:3000`)
- `AUTH_SECRET_KEY` (required in production)
- `AUTH_TOKEN_TTL_MINUTES` (default 60)
- `DATABASE_URL` (default `sqlite:///./data/app.db`)
- `PDF_STORAGE_DIR` (default `data/pdfs`, backend-relative): private durable original PDFs for History restoration; never serve this directory publicly.
- `PDF_STORAGE_BACKEND` (`local` by default or `s3`), `S3_PDF_BUCKET`, and `AWS_REGION`: private original PDF storage. S3 mode requires bucket and region and uses the EC2 IAM role; never put AWS credentials in frontend code.

Frontend (`frontend/.env.local`):
- `NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:8000`)

Update `.env.example` files whenever you add a variable.

## Coding conventions

Python:
- Type hints on all function signatures. Use `async def` for route handlers and any I/O.
- Keep route handlers thin. Put logic in `services/`.
- Validate all request and response bodies with Pydantic.
- Raise `HTTPException` with clear messages for client errors (wrong file type, oversized file, unparseable PDF).
- Log with the standard `logging` module, never `print`.

TypeScript and React:
- Functional components and hooks only.
- Strict TypeScript. Avoid `any`; define types for every API response in `lib/api.ts`.
- Tailwind for styling. Do not add a second CSS framework.
- Handle loading, empty, and error states in every async UI component.

General:
- Small, focused commits with descriptive messages.
- Do not add dependencies without a clear need. Note any new dependency in the summary of your change.
- Do not leave commented-out code, debug prints, or TODOs without an owner or a concrete next step.

## Behavior requirements

Upload:
- Accept only `application/pdf`. Reject other types with a 415 or 400 response.
- Reject files larger than `MAX_UPLOAD_MB`.
- Reject PDFs that yield no extractable text (likely scanned), and say so in the error message.

Summary:
- Generate the summary once per upload and cache it by a SHA-256 hash of the file contents.
- Return the summary as JSON matching the Pydantic schema. If the LLM output fails validation, retry once, then return a clear error.
- The five sections must always be present in the response, even if a section is "Not stated in the paper."

Q&A:
- Answers must be grounded in the uploaded paper. Instruct the model to say when the paper does not contain the answer.
- Stream responses to the frontend.
- When RAG is used, return the source chunks or page numbers used for each answer so the UI can show them.
- Prompt engineering invariants in `backend/app/services/qa.py`:
  * Conversational banter & casual energy: Match friendly energy, invite the user into the paper, and never trigger robotic refusals for greetings.
  * Bibliographic & metadata queries: Answer directly from `<DOCUMENT_METADATA>` block (title, authors, venue, publisher, year).
  * Empirical & document questions: Ground strictly on `<RETRIEVED_CHUNKS>`. Tolerate minor spelling errors if the concept is present in context.
  * Explicitly out-of-scope queries: Politely refuse general trivia unrelated to research.
  * Universal Language Policy: Reply in the user's language using its official native script (e.g., Sinhala Unicode script for Sinhala/Singlish), suppress phonetic slang, preserve academic/technical terms in English, and keep the exact English fallback string (`"The uploaded paper does not contain information to answer this question."`) for ungrounded queries across all languages.
- Current RAG boundary on colloquial/slang queries:
  * While `query_rewriter.py` expands casual English into academic search terms, heavily transliterated phonetic slang (e.g., Singlish) can present retrieval challenges against English embeddings. Future architectural enhancements should include cross-lingual query normalization and hybrid dense-sparse retrieval.

Credibility and reporting signals:
- Process credibility in the background without blocking the upload or summary response.
- External network transmission constraints:
  * Credibility lookups may use only `https://api.crossref.org/works` (and DOI paths), `https://api.openalex.org/works` (and DOI paths), `https://api.semanticscholar.org/graph/v1/paper/search` or `/graph/v1/paper/DOI:...`, `https://api.openaire.eu/search/researchProducts`, and `https://api.core.ac.uk/v3/search/works/`.
  * Only the extracted document title or DOI, or a DOI discovered through a validated identity match, may be used as search data. API credentials stay in backend environment variables (`OPENALEX_API_KEY`, `SEMANTIC_SCHOLAR_API_KEY`, `CORE_API_KEY`). Do not send user email, identity, workspace data, abstracts, or document text. Do not follow registry links or download full text.
  * The document body text, extracted chunks, chat history, and user IDs must NEVER be sent to external services.
- Dynamic header metadata extraction:
  * The dynamic header extraction uses an internal structured call on text already parsed by the application. It receives STRICTLY the isolated Page 1 header block (never the document body) and does not transmit data to external third parties.

## Things to avoid

- Do not send papers to any service other than the configured LLM provider and the explicitly configured private S3 PDF bucket. S3 storage contains original PDF bytes under hash-only keys, never chat history, user identifiers, or workspace information.
- Do not transmit document body text, extracted chunks, chat history, or user IDs to external verification services (such as OpenAlex or other registries). Only Title or DOI string may be queried.
- History PDF viewing retains validated originals in private local storage or the configured private S3 bucket. Store one copy per SHA-256 hash, require a separate ownership row for every accessing account, and never expose storage publicly. In S3 mode new uploads must not silently fall back to local writes; retained local originals may provide a read fallback during migration. Migration must verify downloaded SHA-256 and keep local originals. Workspace deletion/removal must not remove another account's file or access. Keep parser/OCR temporary files temporary and clean them up.
- Do not expose API keys to the frontend. All LLM calls happen in the backend.
- Do not rewrite working code for style alone.
- Authentication is in scope: email and password sign-in with JWT in an HttpOnly cookie. Users are stored in SQLite. Every document, summary, and chat is scoped to the user who uploaded it.
- Do not store passwords in plain text. Do not log passwords, tokens, or the secret key.
- Do not invent citations, page numbers, or quotes. If the source location is unknown, omit it.
- Do not send uploaded papers to any third-party converter. External tools may be linked, but the user uploads to them directly.

## Testing expectations

- Backend: unit tests for `pdf_parser`, the summary schema validation, and the cache. Mock the LLM client in tests; never make real API calls in the test suite.
- Automated fake model testing strategy (`backend/tests/test_natural_chat.py`):
  * Use deterministic recording fakes (`RecordingChatClient`, `RecordingEmbedder`) to differentiate query rewriting calls from streaming response calls.
  * Verify system prompt assembly, `<DOCUMENT_METADATA>` injection, sliding-window history truncation (strictly last 3 turns / 6 messages), and prompt contract invariants offline.
  * Validate that adversarial text inside document excerpts remains contained as passive context and cannot hijack system instructions.
  * Ensure full coverage of language policy rules, English technical term preservation, and fallback sentence immutability without flaky network calls.
- Frontend: at minimum, a smoke test that the upload page and summary view render with fixture data. Tests in `components.test.tsx` and `MarkdownRenderer.test.tsx` must verify LaTeX rendering (`\(...\)` and `\[...\]`) and raw HTML sanitization.
- Include at least two sample research papers in `backend/tests/fixtures/` for manual testing.

## Definition of done

A change is done when:
1. The feature works end to end in the dev servers.
2. Type check, lint, and tests pass.
3. `.env.example` and this file are updated if config or structure changed.
4. The README reflects any user-visible behavior change.

When you finish a task, report what changed, what you tested, and anything you were unable to verify.

## Opt-in web research

- Chat may use the configured LLM provider's Responses API `web_search` tool only
  when the user explicitly selects Search the web. This is a narrow exception to
  the external lookup restrictions above: only a short research query resolved
  from the current message, selected paper titles, and recent chat may be sent to
  web search. The configured LLM may use recent chat to resolve topics, never as
  factual evidence. Never attach document text, retrieved chunks, history, user IDs,
  or workspace information. Registry credibility restrictions remain unchanged.
- `WEB_SEARCH_ENABLED` defaults to false; `WEB_SEARCH_MODEL` defaults to `gpt-4.1`.
  Only enable with a provider/model supporting Responses API web search.
- Web enhancement must combine paper and web evidence in separately labelled
  sections and continue paper Q&A with a clear notice on search failure. Preserve
  provider citation URLs in history and exports. Combined answers must never receive
  paper-only verification badges.

## Browser voice input

- Voice is opt-in using browser SpeechRecognition and speechSynthesis, with no
  paid speech APIs or backend audio storage. Clearly disclose browser-vendor speech
  processing; never attach documents or chat history to speech services.
- Reset a visible three-second silence countdown on each nonempty, in-limit
  recognition update. After the pause, stop recording and submit once, with no
  second countdown. Editing or cancellation stops recording and auto-send.
  Paper/mode changes, hidden browser tabs, and unmounts must cancel pending sends and stop recording.
- Prefer compatible localService voices, falling back automatically to compatible
  online browser voices. The user explicitly authorized online answer playback by
  default without a checkbox. This is a narrow exception to external transmission
  restrictions: answer text (potentially containing paper details) may go to the
  browser's speech provider; never attach raw papers or conversation history.
  Keep the disclosure in Help. Hide voice settings; use a single Speak/Stop speaking
  control. Detect voices at mount and on voiceschanged; disable Speak and show a
  short error when no compatible voice is available.
- Automatically speak only successful answers to voice submissions. Preserve written
  citations, omit URLs/citation markers from speech, and provide Stop plus a manual
  playback retry when automatic playback fails. Typed chat must work without voice.

## Browser compatibility

- Target Safari/iOS 15+ and current browsers. Feature-detect optional speech and
  resize APIs; older Safari's speechSynthesis may lack EventTarget methods.
- Typed chat must remain usable without voice support, requestSubmit, persistent
  storage, or working service-worker caching. Keep older viewport-height fallbacks.
- Validate missing-feature behavior offline, but do not claim physical-device
  verification from mocked browser tests.
