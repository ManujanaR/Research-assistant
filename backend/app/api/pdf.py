"""Authenticated original PDF retrieval, including browser range requests."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.services.ownership_service import is_owner
from app.services.pdf_storage import pdf_path

router = APIRouter(prefix="/api/documents", tags=["documents"])
MISSING_PDF = "Original PDF unavailable. Upload the same PDF again to restore viewing."


@router.get("/{doc_hash}/pdf")
async def get_document_pdf(
    doc_hash: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> FileResponse:
    """A known hash alone grants no access, even for a shared stored original."""
    if not is_owner(doc_hash, current_user.id, db=db):
        raise HTTPException(status_code=404, detail=MISSING_PDF)
    try:
        path = pdf_path(doc_hash)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=MISSING_PDF) from exc
    if not await asyncio.to_thread(path.is_file):
        raise HTTPException(status_code=404, detail=MISSING_PDF)
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"paper-{doc_hash[:8]}.pdf",
        content_disposition_type="inline",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
