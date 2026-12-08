"""Authenticated conversation persistence endpoints."""

import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.conversation import Conversation
from app.models.user import User
from app.schemas.conversation import (
    ConversationRequest,
    ConversationResponse,
    ConversationSaveRequest,
    PersistedMessage,
)
from app.services.ownership_service import is_owner

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


def _scope_key(document_hashes: list[str]) -> str:
    return ":".join(sorted(document_hashes))


def _check_ownership(document_hashes: list[str], user_id: str, db: Session) -> None:
    if any(not is_owner(doc_hash, user_id, db=db) for doc_hash in document_hashes):
        raise HTTPException(status_code=404, detail="Document not found.")


@router.post("/load", response_model=ConversationResponse)
async def load_conversation(
    request: ConversationRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationResponse:
    _check_ownership(request.document_hashes, current_user.id, db)
    record = db.get(
        Conversation, (current_user.id, _scope_key(request.document_hashes))
    )
    messages = (
        [
            PersistedMessage.model_validate(item)
            for item in json.loads(record.messages_json)
        ]
        if record
        else []
    )
    return ConversationResponse(
        document_hashes=request.document_hashes,
        messages=messages,
    )


@router.put("", response_model=ConversationResponse)
async def save_conversation(
    request: ConversationSaveRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ConversationResponse:
    _check_ownership(request.document_hashes, current_user.id, db)
    key = _scope_key(request.document_hashes)
    record = db.get(Conversation, (current_user.id, key))
    messages_json = json.dumps(
        [message.model_dump(mode="json") for message in request.messages]
    )
    if record:
        record.messages_json = messages_json
        record.updated_at = datetime.now(UTC)
    else:
        db.add(
            Conversation(
                owner_id=current_user.id,
                scope_key=key,
                messages_json=messages_json,
            )
        )
    db.commit()
    return ConversationResponse(
        document_hashes=request.document_hashes,
        messages=request.messages,
    )
