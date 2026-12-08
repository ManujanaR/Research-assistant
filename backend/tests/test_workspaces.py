"""Saved workspace history tests."""

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.workspaces import (
    create_workspace,
    delete_workspace,
    get_workspace,
    list_workspaces,
    rename_workspace,
    update_workspace,
)
from app.models.conversation import Conversation
from app.models.document import DocumentMetadata
from app.models.user import User
from app.schemas.workspace import WorkspaceRenameRequest, WorkspaceWrite
from app.services.ownership_service import record_owner


@pytest.mark.asyncio
async def test_workspace_create_search_restore_update_rename_delete(
    test_db: Session,
) -> None:
    user = User(id="user-a", email="a@example.com", password_hash="hash")
    test_db.add(user)
    test_db.commit()
    doc_hash = "a" * 64
    record_owner(doc_hash, user.id, db=test_db)
    test_db.add(DocumentMetadata(doc_hash=doc_hash, title="Attention Paper"))
    test_db.commit()
    payload = WorkspaceWrite(
        document_hashes=[doc_hash],
        selected_document_hashes=[doc_hash],
        active_document_hash=doc_hash,
        messages=[],
        persona="reader",
    )

    created = await create_workspace(payload, user, test_db)
    assert created.name == "Attention Paper"
    assert (await list_workspaces(user, test_db, "attention"))[0].id == created.id
    restored = await get_workspace(created.id, user, test_db)
    assert restored.active_document_hash == doc_hash

    updated = await update_workspace(
        created.id, payload.model_copy(update={"persona": "author"}), user, test_db
    )
    assert updated.persona == "author"
    renamed = await rename_workspace(
        created.id, WorkspaceRenameRequest(name="Thesis Review"), user, test_db
    )
    assert renamed.name == "Thesis Review"
    assert (await delete_workspace(created.id, user, test_db)).status_code == 204
    assert await list_workspaces(user, test_db, "") == []


@pytest.mark.asyncio
async def test_workspace_isolation_returns_404(test_db: Session) -> None:
    user_a = User(id="user-a", email="a@example.com", password_hash="hash")
    user_b = User(id="user-b", email="b@example.com", password_hash="hash")
    test_db.add_all([user_a, user_b])
    test_db.commit()
    doc_hash = "b" * 64
    record_owner(doc_hash, user_a.id, db=test_db)
    created = await create_workspace(
        WorkspaceWrite(
            document_hashes=[doc_hash],
            selected_document_hashes=[doc_hash],
            active_document_hash=doc_hash,
        ),
        user_a,
        test_db,
    )

    with pytest.raises(HTTPException) as exc_info:
        await get_workspace(created.id, user_b, test_db)
    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_deleted_legacy_workspace_is_not_recreated(test_db: Session) -> None:
    user = User(id="legacy-user", email="legacy@example.com", password_hash="hash")
    doc_hash = "c" * 64
    test_db.add(user)
    test_db.commit()
    record_owner(doc_hash, user.id, db=test_db)
    test_db.add(Conversation(owner_id=user.id, scope_key=doc_hash, messages_json="[]"))
    test_db.commit()

    migrated = await list_workspaces(user, test_db, "")
    assert len(migrated) == 1
    assert user.workspace_migration_completed is True

    await delete_workspace(migrated[0].id, user, test_db)

    assert await list_workspaces(user, test_db, "") == []
    assert test_db.query(Conversation).filter_by(owner_id=user.id).count() == 1
