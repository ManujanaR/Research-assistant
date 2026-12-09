"""Authenticated original PDF retrieval, including browser range requests."""

import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Annotated

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from app.core.config import get_settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.services.ownership_service import is_owner
from app.services.pdf_storage import pdf_path, read_s3_pdf

router = APIRouter(prefix="/api/documents", tags=["documents"])
MISSING_PDF = "Original PDF unavailable. Upload the same PDF again to restore viewing."
logger = logging.getLogger(__name__)


@router.get("/{doc_hash}/pdf", response_model=None)
async def get_document_pdf(
    doc_hash: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    request: Request,
) -> FileResponse | StreamingResponse:
    """A known hash alone grants no access, even for a shared stored original."""
    if not is_owner(doc_hash, current_user.id, db=db):
        raise HTTPException(status_code=404, detail=MISSING_PDF)
    try:
        path = pdf_path(doc_hash)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=MISSING_PDF) from exc
    headers = {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f'inline; filename="paper-{doc_hash[:8]}.pdf"',
    }
    if get_settings().pdf_storage_backend == "s3":
        try:
            result = await asyncio.to_thread(
                read_s3_pdf, doc_hash, request.headers.get("range")
            )
        except (BotoCoreError, ClientError, OSError) as exc:
            # Keep legacy originals readable during migration; writes never fall back to disk.
            if not await asyncio.to_thread(path.is_file):
                if (
                    isinstance(exc, FileNotFoundError)
                    or isinstance(exc, ClientError)
                    and exc.response.get("Error", {}).get("Code")
                    in {"NoSuchKey", "404"}
                ):
                    raise HTTPException(status_code=404, detail=MISSING_PDF) from exc
                if (
                    isinstance(exc, ClientError)
                    and exc.response.get("Error", {}).get("Code") == "InvalidRange"
                ):
                    raise HTTPException(
                        status_code=416, detail="Requested PDF range is not available."
                    ) from exc
                raise HTTPException(
                    status_code=503,
                    detail="PDF storage is temporarily unavailable. Please retry.",
                ) from exc
            logger.warning(
                "Serving retained local PDF %s after S3 failure (%s)",
                doc_hash[:8],
                type(exc).__name__,
            )
        else:
            body = result["Body"]

            def close() -> None:
                body.close()
                result["_client"].close()

            async def chunks() -> AsyncIterator[bytes]:
                try:
                    while chunk := await asyncio.to_thread(body.read, 64 * 1024):
                        yield chunk
                finally:
                    close()

            headers["Accept-Ranges"] = "bytes"
            headers["Content-Length"] = str(result["ContentLength"])
            if result.get("ContentRange"):
                headers["Content-Range"] = result["ContentRange"]
            return StreamingResponse(
                chunks(),
                media_type="application/pdf",
                status_code=206 if result.get("ContentRange") else 200,
                headers=headers,
                background=BackgroundTask(close),
            )
    if not await asyncio.to_thread(path.is_file):
        raise HTTPException(status_code=404, detail=MISSING_PDF)
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"paper-{doc_hash[:8]}.pdf",
        content_disposition_type="inline",
        headers=headers,
    )
