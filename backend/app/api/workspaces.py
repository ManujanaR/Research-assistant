"""Searchable, user-scoped research workspace history."""

import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.conversation import Conversation
from app.models.document import DocumentMetadata
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.conversation import PersistedMessage
from app.schemas.workspace import (
    WorkspaceRenameRequest,
    WorkspaceResponse,
    WorkspaceSummary,
    WorkspaceWrite,
)
from app.services.ownership_service import is_owner

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


def _check_documents(hashes: list[str], user_id: str, db: Session) -> None:
    if any(not is_owner(doc_hash, user_id, db=db) for doc_hash in hashes):
        raise HTTPException(status_code=404, detail="Workspace not found.")


def _titles(hashes: list[str], db: Session) -> list[str]:
    return [
        (metadata.title if metadata and metadata.title else doc_hash[:8])
        for doc_hash in hashes
        for metadata in [db.get(DocumentMetadata, doc_hash)]
    ]


def _response(record: Workspace, db: Session) -> WorkspaceResponse:
    hashes = json.loads(record.document_hashes_json)
    return WorkspaceResponse(
        id=record.id,
        name=record.name,
        document_hashes=hashes,
        selected_document_hashes=json.loads(record.selected_document_hashes_json),
        paper_titles=_titles(hashes, db),
        active_document_hash=record.active_document_hash or hashes[0],
        messages=[
            PersistedMessage.model_validate(item)
            for item in json.loads(record.messages_json)
        ],
        persona=record.persona,
        updated_at=record.updated_at,
    )


def _owned(workspace_id: str, user_id: str, db: Session) -> Workspace:
    record = db.get(Workspace, workspace_id)
    if not record or record.owner_id != user_id:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    return record


def _migrate_legacy(user_id: str, db: Session) -> None:
    user = db.get(User, user_id)
    if not user or user.workspace_migration_completed:
        return
    if not db.query(Workspace).filter(Workspace.owner_id == user_id).first():
        for conversation in db.query(Conversation).filter(
            Conversation.owner_id == user_id
        ):
            hashes = conversation.scope_key.split(":")
            titles = _titles(hashes, db)
            db.add(
                Workspace(
                    owner_id=user_id,
                    name=titles[0]
                    if len(titles) == 1
                    else f"{titles[0]} + {len(titles) - 1} papers",
                    document_hashes_json=json.dumps(hashes),
                    active_document_hash=hashes[0],
                    selected_document_hashes_json=json.dumps(hashes),
                    messages_json=conversation.messages_json,
                    updated_at=conversation.updated_at,
                )
            )
    user.workspace_migration_completed = True
    db.commit()


@router.get("", response_model=list[WorkspaceSummary])
async def list_workspaces(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    search: Annotated[str, Query(max_length=120)] = "",
) -> list[WorkspaceSummary]:
    _migrate_legacy(current_user.id, db)
    records = (
        db.query(Workspace)
        .filter(Workspace.owner_id == current_user.id)
        .order_by(Workspace.updated_at.desc())
        .all()
    )
    needle = search.casefold().strip()
    results = []
    for record in records:
        hashes = json.loads(record.document_hashes_json)
        titles = _titles(hashes, db)
        if (
            needle
            and needle not in record.name.casefold()
            and not any(needle in title.casefold() for title in titles)
        ):
            continue
        results.append(
            WorkspaceSummary(
                id=record.id,
                name=record.name,
                document_hashes=hashes,
                paper_titles=titles,
                updated_at=record.updated_at,
            )
        )
    return results


@router.post("", response_model=WorkspaceResponse, status_code=201)
async def create_workspace(
    request: WorkspaceWrite,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> WorkspaceResponse:
    _check_documents(request.document_hashes, current_user.id, db)
    titles = _titles(request.document_hashes, db)
    name = request.name or (
        titles[0] if len(titles) == 1 else f"{titles[0]} + {len(titles) - 1} papers"
    )
    record = Workspace(
        owner_id=current_user.id,
        name=name,
        document_hashes_json=json.dumps(request.document_hashes),
        selected_document_hashes_json=json.dumps(request.selected_document_hashes),
        active_document_hash=request.active_document_hash,
        messages_json=json.dumps(
            [item.model_dump(mode="json") for item in request.messages]
        ),
        persona=request.persona,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _response(record, db)


@router.get("/{workspace_id}", response_model=WorkspaceResponse)
async def get_workspace(
    workspace_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> WorkspaceResponse:
    return _response(_owned(workspace_id, current_user.id, db), db)


@router.put("/{workspace_id}", response_model=WorkspaceResponse)
async def update_workspace(
    workspace_id: str,
    request: WorkspaceWrite,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> WorkspaceResponse:
    record = _owned(workspace_id, current_user.id, db)
    _check_documents(request.document_hashes, current_user.id, db)
    if request.name:
        record.name = request.name
    record.document_hashes_json = json.dumps(request.document_hashes)
    record.selected_document_hashes_json = json.dumps(request.selected_document_hashes)
    record.active_document_hash = request.active_document_hash
    record.messages_json = json.dumps(
        [item.model_dump(mode="json") for item in request.messages]
    )
    record.persona = request.persona
    record.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(record)
    return _response(record, db)


@router.patch("/{workspace_id}/name", response_model=WorkspaceResponse)
async def rename_workspace(
    workspace_id: str,
    request: WorkspaceRenameRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> WorkspaceResponse:
    record = _owned(workspace_id, current_user.id, db)
    record.name = request.name
    db.commit()
    db.refresh(record)
    return _response(record, db)


@router.delete("/{workspace_id}", status_code=204)
async def delete_workspace(
    workspace_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    db.delete(_owned(workspace_id, current_user.id, db))
    db.commit()
    return Response(status_code=204)
