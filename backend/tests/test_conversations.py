"""Conversation persistence and tenant-isolation tests."""

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.conversations import load_conversation, save_conversation
from app.models.user import User
from app.schemas.conversation import ConversationRequest, ConversationSaveRequest
from app.services.ownership_service import record_owner


@pytest.mark.asyncio
async def test_conversation_round_trip_and_user_isolation(test_db: Session) -> None:
    user_a = User(id="user-a", email="a@example.com", password_hash="hash")
    user_b = User(id="user-b", email="b@example.com", password_hash="hash")
    test_db.add_all([user_a, user_b])
    test_db.commit()
    doc_hash = "a" * 64
    record_owner(doc_hash, user_a.id, db=test_db)
    record_owner(doc_hash, user_b.id, db=test_db)
    payload = ConversationSaveRequest.model_validate(
        {
            "document_hashes": [doc_hash],
            "messages": [
                {
                    "id": "assistant-1",
                    "role": "assistant",
                    "content": "Supported answer.",
                    "sources": [{"page_number": 2, "snippet": "Evidence."}],
                    "verification": {
                        "status": "fully_supported",
                        "claims": [
                            {
                                "claim": "Supported answer.",
                                "support": "fully_supported",
                                "sources": [{"page_number": 2, "doc_hash": doc_hash}],
                            }
                        ],
                    },
                    "scope_document_hashes": [doc_hash],
                }
            ],
        }
    )

    saved = await save_conversation(payload, user_a, test_db)
    loaded = await load_conversation(
        ConversationRequest(document_hashes=[doc_hash]), user_a, test_db
    )
    assert loaded.messages == saved.messages

    other = await load_conversation(
        ConversationRequest(document_hashes=[doc_hash]), user_b, test_db
    )
    assert other.messages == []


@pytest.mark.asyncio
async def test_conversation_requires_document_ownership(test_db: Session) -> None:
    user = User(id="user-a", email="a@example.com", password_hash="hash")
    test_db.add(user)
    test_db.commit()
    with pytest.raises(HTTPException) as exc_info:
        await load_conversation(
            ConversationRequest(document_hashes=["b" * 64]), user, test_db
        )
    assert exc_info.value.status_code == 404
