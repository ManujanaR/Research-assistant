from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

ResearchRole = Literal[
    "student", "researcher", "lecturer", "professor", "industry", "other"
]
PreferredLanguage = Literal["en", "si", "ta"]


def _validate_bcrypt_length(value: str) -> str:
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Password must be 72 UTF-8 bytes or fewer.")
    return value


def _clean_interests(values: list[str]) -> list[str]:
    cleaned = [value.strip() for value in values if value.strip()]
    if any(len(value) > 40 for value in cleaned):
        raise ValueError("Research interests must be 40 characters or fewer.")
    if len({value.casefold() for value in cleaned}) != len(cleaned):
        raise ValueError("Research interests must be unique.")
    return cleaned


class SignUpRequest(BaseModel):
    """Sign up request schema."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr = Field(
        ...,
        description="User email address, formatted as a valid email.",
    )
    password: str = Field(
        ...,
        min_length=8,
        description="User password, minimum 8 characters.",
    )
    display_name: str | None = None
    role: ResearchRole | None = None
    institution: str | None = Field(default=None, max_length=120)
    research_interests: list[str] | None = Field(default=None, max_length=5)
    preferred_language: PreferredLanguage | None = None

    _password_fits_bcrypt = field_validator("password")(_validate_bcrypt_length)

    @field_validator("research_interests")
    @classmethod
    def validate_interests(cls, values: list[str] | None) -> list[str] | None:
        return _clean_interests(values) if values is not None else None


class SignInRequest(BaseModel):
    """Sign in request schema."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr = Field(
        ...,
        description="User email address, formatted as a valid email.",
    )
    password: str = Field(
        ...,
        description="User plain password.",
    )


class UserResponse(BaseModel):
    """Public user response schema."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: str = Field(
        ...,
        description="Unique user identifier (UUID).",
    )
    email: str = Field(
        ...,
        description="Normalised user email address.",
    )


class ProfileResponse(BaseModel):
    """User profile response schema."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: str = Field(
        ...,
        description="Unique user identifier (UUID).",
    )
    email: str = Field(
        ...,
        description="Normalised user email address.",
    )
    display_name: str | None = Field(
        None,
        description="User display name, or null if unset.",
    )
    role: ResearchRole | None = None
    institution: str | None = None
    research_interests: list[str] = Field(default_factory=list)
    preferred_language: PreferredLanguage | None = None


class UpdateProfileRequest(BaseModel):
    """Update user profile request schema."""

    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(
        None,
        description="Optional display name (1-60 chars after trim, letters, digits, spaces, ., ', -).",
    )
    role: ResearchRole | None = None
    institution: str | None = Field(default=None, max_length=120)
    research_interests: list[str] | None = Field(default=None, max_length=5)
    preferred_language: PreferredLanguage | None = None

    @field_validator("research_interests")
    @classmethod
    def validate_interests(cls, values: list[str] | None) -> list[str] | None:
        return _clean_interests(values) if values is not None else None


class ChangePasswordRequest(BaseModel):
    """Change password request schema."""

    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(
        ...,
        description="Current user password.",
    )
    new_password: str = Field(
        ...,
        description="New user password (minimum 8 characters).",
    )

    _new_password_fits_bcrypt = field_validator("new_password")(_validate_bcrypt_length)
