"""Literature-review matrix schemas."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.cache import HEX_SHA256_PATTERN


class LiteratureMatrixRequest(BaseModel):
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


class LiteratureMatrixRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    doc_hash: str
    title: str = Field(max_length=500)
    problem: str = Field(max_length=3000)
    methodology: str = Field(max_length=3000)
    dataset_sample: str = Field(max_length=3000)
    baselines: str = Field(max_length=3000)
    metrics: str = Field(max_length=3000)
    key_results: str = Field(max_length=3000)
    limitations: str = Field(max_length=3000)
    reproducibility: str = Field(max_length=3000)


class LiteratureMatrixResponse(BaseModel):
    rows: list[LiteratureMatrixRow]


class LiteratureMatrixExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    format: str = Field(pattern="^(csv|docx)$")
    rows: list[LiteratureMatrixRow] = Field(min_length=1, max_length=5)
