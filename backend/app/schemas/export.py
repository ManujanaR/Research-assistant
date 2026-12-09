"""Schemas for document export."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.cache import HEX_SHA256_PATTERN


class ExportSource(BaseModel):
    """Source reference for an exported assistant answer."""

    model_config = ConfigDict(extra="forbid")

    url: str | None = Field(default=None, max_length=2048, pattern=r"^https?://[^\s]+$")

    page_number: int | None = Field(
        default=None,
        description="Page number of the retrieved source chunk.",
    )
    snippet: str | None = Field(
        default=None,
        max_length=200,
        description="Snippet of the retrieved source chunk, at most 200 characters.",
    )
    doc_hash: str | None = None
    document_title: str | None = Field(default=None, max_length=500)


class ExportMessage(BaseModel):
    """A single conversation turn in the export request."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"] = Field(
        ...,
        description="Role of the turn author, either 'user' or 'assistant'.",
    )
    text: str = Field(
        ...,
        max_length=4000,
        description="Message content, at most 4000 characters.",
    )
    sources: list[ExportSource] = Field(
        default_factory=list,
        description="List of optional sources associated with the turn.",
    )
    scope_document_hashes: list[str] = Field(default_factory=list, max_length=5)


class ExportRequest(BaseModel):
    """Request payload for exporting summary and conversation to .docx."""

    model_config = ConfigDict(extra="forbid")

    doc_hash: str | None = Field(
        default=None,
        description="64-character lowercase hexadecimal SHA-256 hash of the paper.",
    )
    doc_hashes: list[str] | None = Field(default=None, min_length=1, max_length=5)
    messages: list[ExportMessage] = Field(
        default_factory=list,
        max_length=200,
        description="Conversation turns to export, up to 200 messages.",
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
    def validate_document_scope(self) -> "ExportRequest":
        if bool(self.doc_hash) == bool(self.doc_hashes):
            raise ValueError("Provide exactly one of doc_hash or doc_hashes.")
        return self

    @property
    def document_hashes(self) -> list[str]:
        return self.doc_hashes or ([self.doc_hash] if self.doc_hash else [])
