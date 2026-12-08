"""Schemas for persisted, user-scoped conversations."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.chat import ChatSource
from app.services.cache import HEX_SHA256_PATTERN


class PersistedClaimSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_number: int | None = Field(default=None, ge=1)
    doc_hash: str | None = None
    document_title: str | None = Field(default=None, max_length=500)


class PersistedClaim(BaseModel):
    model_config = ConfigDict(extra="forbid")

    claim: str = Field(min_length=1, max_length=1000)
    support: Literal["fully_supported", "partially_supported", "unsupported"]
    sources: list[PersistedClaimSource] = Field(default_factory=list, max_length=10)


class PersistedVerification(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["fully_supported", "partially_supported", "unsupported"]
    claims: list[PersistedClaim] = Field(default_factory=list, max_length=20)


class PersistedMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=100)
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)
    sources: list[ChatSource] = Field(default_factory=list, max_length=12)
    verification: PersistedVerification | None = None
    scope_document_hashes: list[str] = Field(default_factory=list, max_length=5)


class ConversationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_hashes: list[str] = Field(min_length=1, max_length=5)

    @field_validator("document_hashes")
    @classmethod
    def validate_hashes(cls, values: list[str]) -> list[str]:
        if len(set(values)) != len(values):
            raise ValueError("Document hashes must be unique.")
        if any(not HEX_SHA256_PATTERN.match(value) for value in values):
            raise ValueError("Every document hash must be a valid SHA-256 hash.")
        return values


class ConversationSaveRequest(ConversationRequest):
    messages: list[PersistedMessage] = Field(default_factory=list, max_length=200)


class ConversationResponse(BaseModel):
    document_hashes: list[str]
    messages: list[PersistedMessage]
