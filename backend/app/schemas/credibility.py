"""Pydantic schemas for document credibility and reporting signals."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DISCLAIMER = "Registry metadata and reporting signals do not establish scientific correctness. Missing records mean not verified, not untrustworthy."


class RegistryEvidence(BaseModel):
    """A dated registry observation; unmatched candidates never become facts."""

    provider: Literal["Crossref", "OpenAlex", "Semantic Scholar", "OpenAIRE", "CORE"]
    status: Literal[
        "pending", "matched", "not_found", "conflict", "unavailable", "not_configured"
    ] = "pending"
    checked_at: str | None = None
    method: Literal["doi", "title"] | None = None
    title: str | None = None
    doi: str | None = None
    record_url: str | None = None
    match_confidence: float = 0.0
    authors: list[str] = Field(default_factory=list)
    institutions: list[str] = Field(default_factory=list)
    year: int | None = None
    publisher: str | None = None
    venue: str | None = None
    citation_count: int | None = None
    influential_citation_count: int | None = None
    open_access: bool | None = None
    repositories: list[str] = Field(default_factory=list)
    metadata_sources: list[str] = Field(default_factory=list)
    related_resources: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    publication_updates: list[str] = Field(default_factory=list)
    retracted: bool = False
    corrected: bool = False
    message: str | None = None


class CredibilitySignals(BaseModel):
    """Detailed structural and external signals breakdown."""

    model_config = ConfigDict(extra="ignore")

    version: int = 1
    identity_status: Literal["verified", "partial", "conflicting", "not_verified"] = (
        "not_verified"
    )
    providers: list[RegistryEvidence] = Field(default_factory=list)

    has_doi: bool = False
    doi: str | None = None
    matched_venue: str | None = None
    title_similarity: float = 0.0
    citation_count: int = 0
    reference_count_estimated: int = 0
    is_reference_count_estimated: bool = True
    author_academic_affiliation: bool = False
    has_limitations_section: bool = False
    open_artifacts_detected: bool = False
    structure_sections_found: int = 0

    # Legacy numeric fields retained for API compatibility.
    venue_points: int = 0
    citation_points: int = 0
    reference_points: int = 0
    affiliation_points: int = 0
    structure_points: int = 0
    bonus_points: int = 0

    # Aliases for frontend compatibility
    estimated_references: int = 0
    recorded_citations: int = 0
    has_academic_affiliation: bool = False


class CredibilityResponse(BaseModel):
    """API response schema for document credibility evaluation."""

    model_config = ConfigDict(extra="ignore")

    status: Literal["completed", "processing", "failed"] = "processing"
    external_check: Literal["matched", "not_matched", "skipped", "error"] = "skipped"
    score: int = 0
    badge_label: str = "Not verified"
    badge_variant: Literal["success", "warning", "neutral"] = "neutral"
    signals: CredibilitySignals = Field(default_factory=CredibilitySignals)
    disclaimer: str = DISCLAIMER
