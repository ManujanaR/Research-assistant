"""S3 behavior with the real SDK stubber, never credentials or network calls."""

import base64
import hashlib
import io
from unittest.mock import MagicMock

import boto3
import pytest
from botocore.exceptions import ClientError
from botocore.response import StreamingBody
from botocore.stub import Stubber
from fastapi import HTTPException

from app.core.config import Settings, get_settings
from app.services import pdf_storage
from app.services.pdf_storage import pdf_path, store_pdf, write_s3_pdf
from scripts.migrate_pdfs_to_s3 import migrate
from tests.conftest import AuthenticatedTestClient

PDF = b"%PDF-1.4\nS3 test\n%%EOF"
HASH = hashlib.sha256(PDF).hexdigest()
BUCKET = "test-private-pdfs"


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    monkeypatch.setenv("PDF_STORAGE_BACKEND", "s3")
    monkeypatch.setenv("S3_PDF_BUCKET", BUCKET)
    monkeypatch.setenv("AWS_REGION", "ap-southeast-2")
    get_settings.cache_clear()
    client = MagicMock()
    client.list_objects_v2.side_effect = error("AccessDenied", 403)
    monkeypatch.setattr(pdf_storage, "s3_client", lambda: client)
    return client


def error(code: str, status: int) -> ClientError:
    return ClientError(
        {"Error": {"Code": code}, "ResponseMetadata": {"HTTPStatusCode": status}},
        "S3Operation",
    )


@pytest.mark.asyncio
async def test_s3_upload_uses_checksum_encryption_and_conditional_dedup(
    s3: MagicMock,
) -> None:
    await store_pdf(HASH, PDF)
    args = s3.put_object.call_args.kwargs
    assert args["Bucket"] == BUCKET and args["Key"] == f"pdfs/{HASH}.pdf"
    assert args["Body"] == PDF and args["IfNoneMatch"] == "*"
    assert args["ServerSideEncryption"] == "AES256" and "ACL" not in args
    assert (
        args["ChecksumSHA256"]
        == base64.b64encode(hashlib.sha256(PDF).digest()).decode()
    )
    assert not pdf_path(HASH).exists()
    s3.put_object.side_effect = error("PreconditionFailed", 412)
    await store_pdf(HASH, PDF)
    s3.put_object.side_effect = error("AccessDenied", 403)
    with pytest.raises(HTTPException) as exc:
        await store_pdf(HASH, PDF)
    assert exc.value.status_code == 503 and not pdf_path(HASH).exists()


def test_real_sdk_accepts_conditional_put_parameters(
    monkeypatch: pytest.MonkeyPatch,
    s3: MagicMock,
) -> None:
    client = boto3.client(
        "s3",
        region_name="ap-southeast-2",
        aws_access_key_id="fake",
        aws_secret_access_key="fake",
    )
    monkeypatch.setattr(pdf_storage, "s3_client", lambda: client)
    with Stubber(client) as stub:
        stub.add_response(
            "put_object",
            {},
            {
                "Bucket": get_settings().s3_pdf_bucket,
                "Key": f"pdfs/{HASH}.pdf",
                "Body": PDF,
                "ContentType": "application/pdf",
                "CacheControl": "private, no-store",
                "ServerSideEncryption": "AES256",
                "IfNoneMatch": "*",
                "ChecksumSHA256": base64.b64encode(
                    hashlib.sha256(PDF).digest()
                ).decode(),
            },
        )
        write_s3_pdf(HASH, PDF)
        stub.assert_no_pending_responses()


def test_s3_rejects_hash_mismatch_before_writing(s3: MagicMock) -> None:
    with pytest.raises(ValueError):
        write_s3_pdf(HASH, b"wrong contents")
    s3.put_object.assert_not_called()


def test_owner_checks_precede_s3_and_ranges_are_streamed(
    auth_client: AuthenticatedTestClient, s3: MagicMock
) -> None:
    assert auth_client.get(f"/api/documents/{HASH}/pdf").status_code == 404
    s3.get_object.assert_not_called()
    auth_client.record_ownership(HASH)
    body = StreamingBody(io.BytesIO(PDF[:8]), 8)
    s3.get_object.return_value = {
        "Body": body,
        "ContentLength": 8,
        "ContentRange": f"bytes 0-7/{len(PDF)}",
    }
    response = auth_client.get(
        f"/api/documents/{HASH}/pdf", headers={"Range": "bytes=0-7"}
    )
    assert response.status_code == 206 and response.content == PDF[:8]
    assert response.headers["cache-control"] == "private, no-store"
    assert response.headers["content-range"] == f"bytes 0-7/{len(PDF)}"
    s3.get_object.assert_called_once_with(
        Bucket=BUCKET, Key=f"pdfs/{HASH}.pdf", Range="bytes=0-7"
    )
    assert body._raw_stream.closed
    invalid = auth_client.get(
        f"/api/documents/{HASH}/pdf", headers={"Range": "bytes=0-1,4-5"}
    )
    assert invalid.status_code == 416


def test_read_errors_preserve_local_fallback_without_hiding_cloud_write_errors(
    auth_client: AuthenticatedTestClient, s3: MagicMock
) -> None:
    auth_client.record_ownership(HASH)
    s3.get_object.side_effect = error("AccessDenied", 403)
    assert auth_client.get(f"/api/documents/{HASH}/pdf").status_code == 503
    path = pdf_path(HASH)
    path.parent.mkdir()
    path.write_bytes(PDF)
    assert auth_client.get(f"/api/documents/{HASH}/pdf").content == PDF
    path.unlink()
    s3.get_object.side_effect = error("NoSuchKey", 404)
    assert auth_client.get(f"/api/documents/{HASH}/pdf").status_code == 404


def test_missing_s3_key_with_prefix_limited_listing_returns_reupload_message(
    auth_client: AuthenticatedTestClient,
    s3: MagicMock,
) -> None:
    auth_client.record_ownership(HASH)
    s3.get_object.side_effect = error("AccessDenied", 403)
    s3.list_objects_v2.side_effect = None
    s3.list_objects_v2.return_value = {"Contents": []}
    response = auth_client.get(f"/api/documents/{HASH}/pdf")
    assert (
        response.status_code == 404
        and "Upload the same PDF again" in response.json()["detail"]
    )
    s3.list_objects_v2.assert_called_once_with(
        Bucket=BUCKET, Prefix=f"pdfs/{HASH}.pdf", MaxKeys=1
    )
    s3.list_objects_v2.return_value = {"Contents": [{"Key": f"pdfs/{HASH}.pdf"}]}
    assert auth_client.get(f"/api/documents/{HASH}/pdf").status_code == 503


def test_migration_dry_run_upload_verification_and_retention(s3: MagicMock) -> None:
    path = pdf_path(HASH)
    path.parent.mkdir()
    path.write_bytes(PDF)
    assert migrate() == 0
    s3.put_object.assert_not_called()
    s3.get_object.assert_not_called()
    s3.get_object.side_effect = lambda **kwargs: {
        "Body": StreamingBody(io.BytesIO(PDF), len(PDF)),
        "_client": s3,
    }
    assert migrate(apply=True) == 0 and path.read_bytes() == PDF
    assert migrate(verify_only=True) == 0
    s3.put_object.assert_called_once()
    s3.get_object.side_effect = lambda **kwargs: {
        "Body": StreamingBody(io.BytesIO(b"corrupt"), 7),
        "_client": s3,
    }
    assert migrate(verify_only=True) == 1 and path.read_bytes() == PDF


def test_migration_rejects_incorrect_local_hash(s3: MagicMock) -> None:
    path = pdf_path(HASH)
    path.parent.mkdir()
    path.write_bytes(b"incorrect")
    assert migrate(apply=True) == 1
    s3.put_object.assert_not_called()


def test_s3_configuration_requires_bucket_and_region() -> None:
    with pytest.raises(ValueError, match="S3_PDF_BUCKET and AWS_REGION"):
        Settings(
            _env_file=None, PDF_STORAGE_BACKEND="s3", S3_PDF_BUCKET="", AWS_REGION=""
        )
