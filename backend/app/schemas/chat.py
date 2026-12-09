from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.cache import HEX_SHA256_PATTERN


class ChatMessage(BaseModel):
    """A single turn in the chat history."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"] = Field(
        ...,
        description="Role of the message sender, either user or assistant.",
    )
    content: str = Field(
        ...,
        max_length=4000,
        description="Content of the chat message (max 4000 characters).",
    )


class ChatRequest(BaseModel):
    """Request schema for querying the uploaded paper via chat."""

    model_config = ConfigDict(extra="forbid")

    doc_hash: str | None = Field(
        default=None,
        description="64-character lowercase hexadecimal SHA-256 hash of the document.",
    )
    doc_hashes: list[str] | None = Field(
        default=None,
        min_length=1,
        max_length=5,
        description="One to five document hashes defining this message's paper scope.",
    )
    message: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="Current user question (1 to 2000 characters).",
    )
    history: list[ChatMessage] = Field(
        default_factory=list,
        description="Prior conversation history turns.",
    )
    web_search: bool = False

    persona: Literal["reader", "author"] = Field(
        default="reader",
        description="Answering mode: strict reading or document-grounded author critique.",
    )

    @field_validator("doc_hash")
    @classmethod
    def validate_doc_hash(cls, value: str | None) -> str | None:
        """Validate that doc_hash is strictly 64 lowercase hexadecimal characters."""
        if value is not None and (
            not isinstance(value, str) or not HEX_SHA256_PATTERN.match(value)
        ):
            raise ValueError(f"Invalid SHA-256 hash: {value!r}")
        return value

    @field_validator("doc_hashes")
    @classmethod
    def validate_doc_hashes(cls, values: list[str] | None) -> list[str] | None:
        if values is None:
            return None
        if any(not HEX_SHA256_PATTERN.match(value) for value in values):
            raise ValueError("Every document hash must be a valid SHA-256 hash.")
        if len(set(values)) != len(values):
            raise ValueError("Document hashes must be unique.")
        return values

    @model_validator(mode="after")
    def validate_document_scope(self) -> "ChatRequest":
        if bool(self.doc_hash) == bool(self.doc_hashes):
            raise ValueError("Provide exactly one of doc_hash or doc_hashes.")
        return self

    @property
    def document_hashes(self) -> list[str]:
        return self.doc_hashes or ([self.doc_hash] if self.doc_hash else [])


class ChatSource(BaseModel):
    """Source citation snippet and page provenance from retrieved chunks."""

    model_config = ConfigDict(extra="forbid")

    url: str | None = Field(default=None, max_length=2048, pattern=r"^https?://[^\s]+$")

    page_number: int | None = Field(
        default=None,
        description="Page number where the source excerpt was found.",
    )
    doc_hash: str | None = Field(default=None, description="Source document hash.")
    document_title: str | None = Field(
        default=None,
        max_length=500,
        description="Human-readable source document title.",
    )
    snippet: str = Field(
        ...,
        max_length=200,
        description="Exact excerpt substring from the chunk (max 200 characters).",
    )
