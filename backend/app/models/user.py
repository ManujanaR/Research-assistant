import uuid
from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class User(Base):
    """User account model for authentication and document ownership."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    password_hash: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )
    display_name: Mapped[str | None] = mapped_column(
        String(60),
        nullable=True,
        default=None,
    )
    role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    institution: Mapped[str | None] = mapped_column(String(120), nullable=True)
    research_interests_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]"
    )
    preferred_language: Mapped[str | None] = mapped_column(String(10), nullable=True)
    workspace_migration_completed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    token_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
