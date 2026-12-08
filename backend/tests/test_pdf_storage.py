"""Original PDF persistence, authenticated retrieval, and shared-account isolation."""

import hashlib
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.models.document import DocumentOwnership
from app.services import pdf_storage
from app.services.pdf_storage import pdf_path, store_pdf
from tests.conftest import AuthenticatedTestClient

PDF = b"%PDF-1.4\nprivate sample original\n%%EOF\n"
HASH = hashlib.sha256(PDF).hexdigest()


@pytest.mark.asyncio
async def test_atomic_deduplication_and_storage_survives_new_settings() -> None:
    await store_pdf(HASH, PDF)
    path = pdf_path(HASH)
    original_stat = path.stat()
    await store_pdf(HASH, PDF)
    get_settings.cache_clear()
    assert pdf_path(HASH).read_bytes() == PDF
    assert path.stat().st_mtime_ns == original_stat.st_mtime_ns
    assert path.stat().st_mode & 0o777 == 0o600
    assert list(path.parent.iterdir()) == [path]


@pytest.mark.parametrize("value", ["../secret", "A" * 64, "f" * 65, "f" * 63])
def test_storage_rejects_untrusted_paths(value: str) -> None:
    with pytest.raises(ValueError):
        pdf_path(value)


@pytest.mark.asyncio
async def test_storage_failure_returns_retryable_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(*args: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(pdf_storage, "_write_pdf", fail)
    with pytest.raises(HTTPException) as exc:
        await store_pdf(HASH, PDF)
    assert exc.value.status_code == 503
    assert "retry" in exc.value.detail


@pytest.mark.asyncio
async def test_five_originals_can_be_viewed_after_login_again(
    auth_client: AuthenticatedTestClient,
) -> None:
    originals = [PDF + str(i).encode() for i in range(5)]
    for content in originals:
        doc_hash = hashlib.sha256(content).hexdigest()
        await store_pdf(doc_hash, content)
        auth_client.record_ownership(doc_hash)

    # A fresh browser has no blob URLs or cookies; sign back into the same account.
    browser = TestClient(app)
    try:
        assert browser.get(f"/api/documents/{HASH}/pdf").status_code == 401
        response = browser.post(
            "/api/auth/signin",
            json={"email": auth_client.email, "password": "Password123!"},
        )
        assert response.status_code == 200
        for content in originals:
            doc_hash = hashlib.sha256(content).hexdigest()
            response = browser.get(f"/api/documents/{doc_hash}/pdf")
            assert response.status_code == 200 and response.content == content
            assert response.headers["content-type"] == "application/pdf"
            assert response.headers["cache-control"] == "private, no-store"
            assert response.headers["x-content-type-options"] == "nosniff"
            assert response.headers["content-disposition"].startswith("inline;")
        ranged = browser.get(
            f"/api/documents/{doc_hash}/pdf", headers={"Range": "bytes=0-7"}
        )
        assert ranged.status_code == 206 and ranged.content == content[:8]
    finally:
        browser.close()


@pytest.mark.asyncio
async def test_shared_original_does_not_grant_access_by_hash(
    auth_client: AuthenticatedTestClient, auth_client_other: AuthenticatedTestClient
) -> None:
    await store_pdf(HASH, PDF)
    auth_client.record_ownership(HASH)
    unknown = auth_client_other.get(f"/api/documents/{'0' * 64}/pdf")
    denied = auth_client_other.get(f"/api/documents/{HASH}/pdf")
    assert denied.status_code == unknown.status_code == 404
    assert denied.content == unknown.content
    auth_client_other.record_ownership(HASH)
    assert auth_client_other.get(f"/api/documents/{HASH}/pdf").content == PDF
    assert len(list(pdf_path(HASH).parent.glob("*.pdf"))) == 1

    ownership = auth_client.db.get(DocumentOwnership, (HASH, auth_client.user_id))
    auth_client.db.delete(ownership)
    auth_client.db.commit()
    assert auth_client.get(f"/api/documents/{HASH}/pdf").status_code == 404
    assert auth_client_other.get(f"/api/documents/{HASH}/pdf").content == PDF
    assert pdf_path(HASH).exists()


def test_legacy_owner_without_original_receives_reupload_message(
    auth_client: AuthenticatedTestClient,
) -> None:
    auth_client.record_ownership(HASH)
    response = auth_client.get(f"/api/documents/{HASH}/pdf")
    assert response.status_code == 404
    assert "Upload the same PDF again" in response.json()["detail"]
    assert not Path(get_settings().pdf_storage_dir).exists()
