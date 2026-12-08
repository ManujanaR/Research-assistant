"""Saved workspace API schemas."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.conversation import PersistedMessage
from app.services.cache import HEX_SHA256_PATTERN


class WorkspaceWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    document_hashes: list[str] = Field(min_length=1, max_length=5)
    selected_document_hashes: list[str] = Field(min_length=1, max_length=5)
    active_document_hash: str
    messages: list[PersistedMessage] = Field(default_factory=list, max_length=200)
    persona: Literal["reader", "author"] = "reader"

    @field_validator("document_hashes")
    @classmethod
    def validate_hashes(cls, values: list[str]) -> list[str]:
        if len(set(values)) != len(values):
            raise ValueError("Document hashes must be unique.")
        if any(not HEX_SHA256_PATTERN.match(value) for value in values):
            raise ValueError("Every document hash must be a valid SHA-256 hash.")
        return values

    @model_validator(mode="after")
    def validate_active_document(self) -> "WorkspaceWrite":
        if self.active_document_hash not in self.document_hashes:
            raise ValueError("Active document must belong to the workspace.")
        if not set(self.selected_document_hashes).issubset(self.document_hashes):
            raise ValueError("Selected documents must belong to the workspace.")
        return self


class WorkspaceSummary(BaseModel):
    id: str
    name: str
    document_hashes: list[str]
    paper_titles: list[str]
    updated_at: datetime


class WorkspaceResponse(WorkspaceSummary):
    selected_document_hashes: list[str]
    active_document_hash: str
    messages: list[PersistedMessage]
    persona: Literal["reader", "author"]


class WorkspaceRenameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
