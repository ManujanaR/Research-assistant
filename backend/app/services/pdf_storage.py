"""Private content-addressed originals, shared only through account ownership checks."""

import asyncio
import base64
import hashlib
import logging
import os
import re
import tempfile
from contextlib import closing
from pathlib import Path
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def s3_client() -> Any:
    """The SDK obtains temporary credentials from the EC2 instance role."""
    return boto3.client(
        "s3",
        region_name=get_settings().aws_region,
        config=Config(
            connect_timeout=5,
            read_timeout=15,
            retries={"mode": "standard", "total_max_attempts": 3},
        ),
    )


def s3_key(doc_hash: str) -> str:
    pdf_path(doc_hash)
    return f"pdfs/{doc_hash}.pdf"


def write_s3_pdf(doc_hash: str, content: bytes) -> None:
    """Conditional writes deduplicate without overwriting an existing object."""
    key = s3_key(doc_hash)
    digest = hashlib.sha256(content).digest()
    if digest.hex() != doc_hash:
        raise ValueError("PDF contents do not match the document hash")
    with closing(s3_client()) as client:
        try:
            client.put_object(
                Bucket=get_settings().s3_pdf_bucket,
                Key=key,
                Body=content,
                ContentType="application/pdf",
                CacheControl="private, no-store",
                ServerSideEncryption="AES256",
                IfNoneMatch="*",
                ChecksumSHA256=base64.b64encode(digest).decode("ascii"),
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") not in {
                "PreconditionFailed",
                "412",
            }:
                raise


def read_s3_pdf(doc_hash: str, byte_range: str | None = None) -> dict[str, Any]:
    """Open an S3 response; caller owns and closes the returned streaming body."""
    key = s3_key(doc_hash)
    if byte_range and not re.fullmatch(r"bytes=(?:\d+-\d*|-\d+)", byte_range):
        raise HTTPException(
            status_code=416, detail="Only a single valid byte range is supported."
        )
    client = s3_client()
    try:
        params = {"Bucket": get_settings().s3_pdf_bucket, "Key": key}
        if byte_range:
            params["Range"] = byte_range
        result = client.get_object(**params)
        result["_client"] = client
        return result
    except BaseException as exc:
        try:
            # Prefix-scoped ListBucket permission makes missing GETs return 403, not 404.
            if isinstance(exc, ClientError) and exc.response.get("Error", {}).get(
                "Code"
            ) in {"AccessDenied", "403"}:
                listed = client.list_objects_v2(
                    Bucket=get_settings().s3_pdf_bucket, Prefix=key, MaxKeys=1
                )
                if not any(
                    item.get("Key") == key for item in listed.get("Contents", [])
                ):
                    raise FileNotFoundError("Original PDF is absent from S3") from exc
        finally:
            client.close()
        raise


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
        writer = (
            write_s3_pdf if get_settings().pdf_storage_backend == "s3" else _write_pdf
        )
        await asyncio.to_thread(writer, doc_hash, content)
    except (OSError, BotoCoreError, ClientError) as exc:
        logger.warning(
            "Could not persist PDF %s (%s)", doc_hash[:8], type(exc).__name__
        )
        raise HTTPException(
            status_code=503,
            detail="Could not save the original PDF. Please retry the upload.",
        ) from exc
