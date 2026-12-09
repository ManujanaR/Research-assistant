import { parseSSE } from "./sse";

export interface UploadResponse {
  doc_hash: string;
  filename: string;
  size_bytes: number;
  page_count: number;
  chunk_count: number;
  ocr_used?: boolean;
}

export interface SummaryHeader {
  title: string;
  authors: string;
  abstract: string;
}

export interface SummaryResponse {
  header: SummaryHeader;
  title_authors_abstract?: string;
  problem_statement: string;
  methodology: string;
  key_results: string;
  conclusion: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatSource {
  url?: string | null;
  page_number: number | null;
  snippet: string;
  doc_hash?: string | null;
  document_title?: string | null;
}

export type EvidenceSupport =
  | "fully_supported"
  | "partially_supported"
  | "unsupported";

export interface ClaimEvidence {
  claim: string;
  support: EvidenceSupport;
  sources: Pick<
    ChatSource,
    "page_number" | "doc_hash" | "document_title"
  >[];
}

export interface AnswerVerification {
  status: EvidenceSupport;
  claims: ClaimEvidence[];
}

export interface PersistedChatMessage extends ChatMessage {
  id: string;
  sources: ChatSource[];
  verification?: AnswerVerification | null;
  scope_document_hashes: string[];
}

export interface ConversationResponse {
  document_hashes: string[];
  messages: PersistedChatMessage[];
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  document_hashes: string[];
  paper_titles: string[];
  updated_at: string;
}

export interface WorkspaceResponse extends WorkspaceSummary {
  selected_document_hashes: string[];
  active_document_hash: string;
  messages: PersistedChatMessage[];
  persona: "reader" | "author";
}

export interface WorkspaceWrite {
  name?: string;
  document_hashes: string[];
  selected_document_hashes: string[];
  active_document_hash: string;
  messages: PersistedChatMessage[];
  persona: "reader" | "author";
}

export interface LiteratureMatrixRow {
  doc_hash: string;
  title: string;
  problem: string;
  methodology: string;
  dataset_sample: string;
  baselines: string;
  metrics: string;
  key_results: string;
  limitations: string;
  reproducibility: string;
}

export interface UserResponse {
  id: string;
  email: string;
  display_name?: string | null;
  role?: ResearchRole | null;
  institution?: string | null;
  research_interests?: string[];
  preferred_language?: PreferredLanguage | null;
}

export type ResearchRole = "student" | "researcher" | "lecturer" | "professor" | "industry" | "other";
export type PreferredLanguage = "en" | "si" | "ta";

export interface ProfileResponse extends UserResponse {
  display_name: string | null;
  role: ResearchRole | null;
  institution: string | null;
  research_interests: string[];
  preferred_language: PreferredLanguage | null;
}

export interface ProfileUpdate {
  display_name: string | null;
  role: ResearchRole | null;
  institution: string | null;
  research_interests: string[];
  preferred_language: PreferredLanguage | null;
}

export interface ExportSource {
  url?: string | null;
  page_number?: number | null;
  snippet?: string | null;
  doc_hash?: string | null;
  document_title?: string | null;
}

export interface ExportMessage {
  role: "user" | "assistant";
  text: string;
  sources?: ExportSource[];
  scope_document_hashes?: string[];
}

export interface ExportResponse {
  blob: Blob;
  filename: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export interface StreamChatParams {
  web_search?: boolean;
  doc_hash?: string;
  doc_hashes?: string[];
  message: string;
  history?: ChatMessage[];
  persona?: "reader" | "author";
}

export interface StreamChatHandlers {
  onToken: (text: string) => void;
  onSources: (sources: ChatSource[]) => void;
  onVerification?: (verification: AnswerVerification) => void;
  onDone: () => void;
  onError: (detail: string) => void;
}

const BASE_URL =
  typeof process.env.NEXT_PUBLIC_API_BASE_URL === "string"
    ? process.env.NEXT_PUBLIC_API_BASE_URL.trim()
    : typeof window !== "undefined"
      ? ""
      : "http://localhost:8000";

interface ValidationErrorItem {
  loc?: (string | number)[];
  msg?: string;
  type?: string;
}

interface ErrorResponseBody {
  detail?: string | ValidationErrorItem[] | unknown;
}

export async function parseErrorResponse(response: Response): Promise<ApiError> {
  const status = response.status;
  let detail: string | undefined;

  try {
    const data = (await response.json()) as ErrorResponseBody;
    if (typeof data?.detail === "string") {
      detail = data.detail;
    } else if (Array.isArray(data?.detail)) {
      const messages = data.detail
        .map((item) => {
          if (typeof item === "object" && item !== null && "msg" in item) {
            const errItem = item as ValidationErrorItem;
            return errItem.msg ?? "";
          }
          return String(item);
        })
        .filter((msg) => msg.length > 0);
      detail = messages.join("; ");
    } else if (data?.detail) {
      detail = String(data.detail);
    }
  } catch {
    // Non-JSON response fallback
  }

  // Canonical mapping for authentication status codes per DESIGN.md section 4.9
  if (status === 401) {
    if (!detail || detail.toLowerCase().includes("unauthorized") || detail === "Not authenticated") {
      detail = detail || "Email or password is incorrect.";
    }
  } else if (status === 404) {
    detail = detail || "Document not found. Upload the PDF first.";
  } else if (status === 409) {
    detail = detail || "An account with this email already exists.";
  } else if (status === 422) {
    if (!detail || detail.toLowerCase().includes("at least 8") || detail.toLowerCase().includes("password")) {
      detail = "Password must be at least 8 characters.";
    }
  } else if (status === 429) {
    detail = detail || "Too many attempts. Try again in a few minutes.";
  }

  return new ApiError(
    status,
    detail || response.statusText || `Request failed with status ${status}`
  );
}

export async function signUp(
  email: string,
  password: string,
  profile: Partial<ProfileUpdate> = {}
): Promise<UserResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/signup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ email, password, ...profile }),
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UserResponse;
}

export async function signIn(
  email: string,
  password: string
): Promise<UserResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/signin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ email, password }),
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UserResponse;
}

export async function signOut(): Promise<{ status: string }> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/signout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as { status: string };
}

export async function getMe(): Promise<UserResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/me`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UserResponse;
}

export async function getProfile(): Promise<ProfileResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/profile`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      credentials: "include",
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ProfileResponse;
}

export async function updateProfile(
  profile: ProfileUpdate
): Promise<ProfileResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/profile`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "include",
      body: JSON.stringify(profile),
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ProfileResponse;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ status: string }> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/auth/change-password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as { status: string };
}

export async function uploadPdf(file: File): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append("file", file);

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/upload`, {
      method: "POST",
      credentials: "include",
      body: formData,
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UploadResponse;
}

export async function listDocuments(): Promise<UploadResponse[]> {
  const response = await fetch(`${BASE_URL}/api/documents`, {
    credentials: "include",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as UploadResponse[];
}

export async function getDocumentPdf(docHash: string, signal?: AbortSignal): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/documents/${encodeURIComponent(docHash)}/pdf`, {
      credentials: "include", cache: "no-store", signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, err instanceof Error ? err.message : "Could not load the PDF.");
  }
  if (!response.ok) throw await parseErrorResponse(response);
  return response.blob();
}

export async function getSummary(
  docHash: string,
  signal?: AbortSignal
): Promise<SummaryResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ doc_hash: docHash }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = (await response.json()) as SummaryResponse;
  if (data.header) {
    return {
      header: data.header,
      problem_statement: data.problem_statement,
      methodology: data.methodology,
      key_results: data.key_results,
      conclusion: data.conclusion,
    };
  }
  return {
    title_authors_abstract: data.title_authors_abstract,
    problem_statement: data.problem_statement,
    methodology: data.methodology,
    key_results: data.key_results,
    conclusion: data.conclusion,
  } as unknown as SummaryResponse;
}

export async function streamChat(
  params: StreamChatParams,
  handlers: StreamChatHandlers,
  signal?: AbortSignal
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        ...(params.doc_hashes
          ? { doc_hashes: params.doc_hashes }
          : { doc_hash: params.doc_hash }),
        message: params.message,
        // Bound request context to the backend contract; keep full answers in the UI.
        history: (params.history ?? []).slice(-6).map((message) => ({
          ...message, content: message.content.slice(0, 4000),
        })),
        persona: params.persona ?? "reader",
        web_search: params.web_search ?? false,
      }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      return;
    }
    const message = err instanceof Error ? err.message : "Network error";
    handlers.onError(message);
    throw new ApiError(0, message);
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response);
    handlers.onError(error.detail);
    throw error;
  }

  if (!response.body) {
    const detail = "Response body stream is not available";
    handlers.onError(detail);
    throw new ApiError(response.status, detail);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finished = false;

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return;
      }

      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      const chunk = decoder.decode(value, { stream: true });
      const parsed = parseSSE(buffer, chunk);
      buffer = parsed.remaining;

      for (const ev of parsed.events) {
        if (ev.event === "token") {
          const data = ev.data as { text?: string };
          if (typeof data?.text === "string") {
            handlers.onToken(data.text);
          }
        } else if (ev.event === "sources") {
          const sources = Array.isArray(ev.data)
            ? (ev.data as ChatSource[])
            : [];
          handlers.onSources(sources);
        } else if (ev.event === "verification") {
          handlers.onVerification?.(ev.data as AnswerVerification);
        } else if (ev.event === "done") {
          finished = true;
          handlers.onDone();
        } else if (ev.event === "error") {
          finished = true;
          const data = ev.data as { detail?: string };
          const detail =
            typeof data?.detail === "string"
              ? data.detail
              : "Unknown stream error";
          handlers.onError(detail);
        }
      }
    }

    if (buffer.trim()) {
      const finalParsed = parseSSE(buffer, "\n\n");
      for (const ev of finalParsed.events) {
        if (ev.event === "token") {
          const data = ev.data as { text?: string };
          if (typeof data?.text === "string") {
            handlers.onToken(data.text);
          }
        } else if (ev.event === "sources") {
          const sources = Array.isArray(ev.data)
            ? (ev.data as ChatSource[])
            : [];
          handlers.onSources(sources);
        } else if (ev.event === "verification") {
          handlers.onVerification?.(ev.data as AnswerVerification);
        } else if (ev.event === "done") {
          finished = true;
          handlers.onDone();
        } else if (ev.event === "error") {
          finished = true;
          const data = ev.data as { detail?: string };
          const detail =
            typeof data?.detail === "string"
              ? data.detail
              : "Unknown stream error";
          handlers.onError(detail);
        }
      }
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      return;
    }
    finished = true;
    const detail = err instanceof Error ? err.message : "Stream read error";
    handlers.onError(detail);
    throw new ApiError(0, detail);
  }

  if (!finished) {
    handlers.onError("Stream closed unexpectedly before completion");
  }
}

export async function loadConversation(
  documentHashes: string[]
): Promise<ConversationResponse> {
  const response = await fetch(`${BASE_URL}/api/conversations/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ document_hashes: documentHashes }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as ConversationResponse;
}

export async function saveConversation(
  documentHashes: string[],
  messages: PersistedChatMessage[]
): Promise<ConversationResponse> {
  const response = await fetch(`${BASE_URL}/api/conversations`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ document_hashes: documentHashes, messages }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as ConversationResponse;
}

export async function listWorkspaces(search = ""): Promise<WorkspaceSummary[]> {
  const response = await fetch(
    `${BASE_URL}/api/workspaces?search=${encodeURIComponent(search)}`,
    { credentials: "include" }
  );
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as WorkspaceSummary[];
}

export async function getWorkspace(id: string): Promise<WorkspaceResponse> {
  const response = await fetch(`${BASE_URL}/api/workspaces/${encodeURIComponent(id)}`, {
    credentials: "include",
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as WorkspaceResponse;
}

export async function createWorkspace(data: WorkspaceWrite): Promise<WorkspaceResponse> {
  const response = await fetch(`${BASE_URL}/api/workspaces`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as WorkspaceResponse;
}

export async function updateWorkspace(id: string, data: WorkspaceWrite): Promise<WorkspaceResponse> {
  const response = await fetch(`${BASE_URL}/api/workspaces/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as WorkspaceResponse;
}

export async function renameWorkspace(id: string, name: string): Promise<WorkspaceResponse> {
  const response = await fetch(`${BASE_URL}/api/workspaces/${encodeURIComponent(id)}/name`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as WorkspaceResponse;
}

export async function deleteWorkspace(id: string): Promise<void> {
  const response = await fetch(`${BASE_URL}/api/workspaces/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!response.ok) throw await parseErrorResponse(response);
}

export async function generateLiteratureMatrix(
  documentHashes: string[]
): Promise<LiteratureMatrixRow[]> {
  const response = await fetch(`${BASE_URL}/api/literature-matrix`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ document_hashes: documentHashes }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  const data = (await response.json()) as { rows: LiteratureMatrixRow[] };
  return data.rows;
}

export async function exportLiteratureMatrix(
  format: "csv" | "docx",
  rows: LiteratureMatrixRow[]
): Promise<Blob> {
  const response = await fetch(`${BASE_URL}/api/literature-matrix/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ format, rows }),
  });
  if (!response.ok) throw await parseErrorResponse(response);
  return response.blob();
}

export async function exportReport(
  docHash: string | string[],
  messages: ExportMessage[] = []
): Promise<ExportResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/api/export`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        ...(Array.isArray(docHash)
          ? { doc_hashes: docHash }
          : { doc_hash: docHash }),
        messages: messages.slice(-200),
      }),
    });
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const blob = await response.blob();
  const contentDisposition = response.headers.get("Content-Disposition") || "";
  const firstHash = Array.isArray(docHash) ? docHash[0] : docHash;
  let filename = `mitra-report-${firstHash.slice(0, 8)}.docx`;
  const match = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (match && match[1]) {
    filename = match[1].trim();
  }

  return { blob, filename };
}

export interface RegistryEvidence {
  provider: "Crossref" | "OpenAlex" | "Semantic Scholar" | "OpenAIRE" | "CORE";
  status: "pending" | "matched" | "not_found" | "conflict" | "unavailable" | "not_configured";
  checked_at?: string | null;
  method?: "doi" | "title" | null;
  title?: string | null;
  doi?: string | null;
  record_url?: string | null;
  match_confidence: number;
  authors: string[];
  institutions?: string[];
  year?: number | null;
  publisher?: string | null;
  venue?: string | null;
  citation_count?: number | null;
  influential_citation_count?: number | null;
  open_access?: boolean | null;
  repositories: string[];
  metadata_sources?: string[];
  related_resources: string[];
  warnings: string[];
  publication_updates: string[];
  retracted: boolean;
  corrected: boolean;
  message?: string | null;
}

export interface CredibilitySignals {
  version?: number;
  identity_status?: "verified" | "partial" | "conflicting" | "not_verified";
  providers?: RegistryEvidence[];
  has_limitations_section?: boolean;
  venue_points?: number;
  citation_points?: number;
  reference_points?: number;
  affiliation_points?: number;
  structure_points?: number;
  bonus_points?: number;
  matched_venue?: string | null;
  reference_count_estimated?: number;
  citation_count?: number;
  author_academic_affiliation?: boolean;
  structure_sections_found?: number;
  publication_year?: number | null;
  has_doi?: boolean;
  doi?: string | null;
  open_artifacts_detected?: boolean;
  // Aliases for compatibility
  estimated_references?: number;
  recorded_citations?: number;
  has_academic_affiliation?: boolean;
}

export interface CredibilityResponse {
  status: "processing" | "completed" | "failed";
  external_check: "matched" | "not_matched" | "skipped" | "error";
  score: number;
  badge_label: string;
  badge_variant: "success" | "warning" | "neutral";
  signals: CredibilitySignals;
  disclaimer: string;
}

export async function getDocumentCredibility(
  docHash: string
): Promise<CredibilityResponse> {
  let response: Response;
  try {
    response = await fetch(
      `${BASE_URL}/api/documents/${encodeURIComponent(docHash)}/credibility`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        credentials: "include",
      }
    );
  } catch (err) {
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.json();
}


