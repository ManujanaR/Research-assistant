"""Private content-addressed originals, shared only through account ownership checks."""

import asyncio
import logging
import os
import re
import tempfile
from pathlib import Path

from fastapi import HTTPException

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def pdf_path(doc_hash: str) -> Path:
    """Only validated hashes may become storage paths; filenames never do."""
    if not re.fullmatch(r"[a-f0-9]{64}", doc_hash):
        raise ValueError("Invalid document hash")
    return Path(get_settings().pdf_storage_dir) / f"{doc_hash}.pdf"


def _write_pdf(doc_hash: str, content: bytes) -> None:
    path = pdf_path(doc_hash)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if path.is_file():
        return
    temporary: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=path.parent, prefix=".pdf-", delete=False
        ) as file:
            temporary = file.name
            file.write(content)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
    finally:
        if temporary and os.path.exists(temporary):
            os.unlink(temporary)


async def store_pdf(doc_hash: str, content: bytes) -> None:
    """Persist accepted PDFs atomically; never report upload success on storage failure."""
    try:
        await asyncio.to_thread(_write_pdf, doc_hash, content)
    except OSError as exc:
        logger.warning(
            "Could not persist PDF %s (%s)", doc_hash[:8], type(exc).__name__
        )
        raise HTTPException(
            status_code=503,
            detail="Could not save the original PDF. Please retry the upload.",
        ) from exc
