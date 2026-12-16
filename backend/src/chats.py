from datetime import datetime
from uuid import uuid4

from anyio import from_thread
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pydantic_ai.exceptions import AgentRunError
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import select

from src.auth import CurrentUser, SessionDependency
from src.llm import LLMNotConfigured, generate_reply, generate_review
from src.models import Chat, Review, utc_now
from src.reviews import ReviewArticle, ReviewResponse, build_source_catalog

router = APIRouter(prefix="/chats", tags=["Discussions"])

class ChatCreate(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    title: str = Field(min_length=1, max_length=100)

class ChatSummary(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
    )

    id: int
    title: str
    created_at: datetime
    updated_at: datetime

class MessageCreate(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    content: str = Field(min_length=1, max_length=10000)

class SubjectPreview(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True,
        extra="forbid",
    )

    content: str = Field(min_length=1, max_length=160)

@router.post("", response_model=Chat, status_code=201)
def create_chat(
    payload: ChatCreate,
    user: CurrentUser,
    session: SessionDependency,
):
    discussion = Chat(
        title=payload.title,
        user_id=user.id,
    )

    try:
        session.add(discussion)
        session.commit()
        session.refresh(discussion)
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(
            status_code=503,
            detail="Impossible d'enregistrer la discussion."
        ) from None
    return discussion

@router.get("", response_model=list[ChatSummary])
def list_chats(
    user: CurrentUser,
    session: SessionDependency,
):
    statement = (
        select(Chat)
        .where(Chat.user_id == user.id)
        .order_by(Chat.updated_at.desc(), Chat.id.desc())
    )

    try:
        discussions = session.exec(statement).all()
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Impossible de récupérer les discussions."
        ) from None

    return discussions

@router.get("/{chat_id}", response_model=Chat)
def get_chat(
    chat_id: int,
    user: CurrentUser,
    session: SessionDependency,
):
    statement = select(Chat).where(
        Chat.id == chat_id,
        Chat.user_id == user.id,
    )

    try:
        discussion = session.exec(statement).first()
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Impossible de récupérer la discussion."
        ) from None

    if discussion is None:
        raise HTTPException(
            status_code=404,
            detail="Discussion introuvable."
        )

    return discussion

@router.post("/{chat_id}/messages", response_model=Chat)
def send_message(
    chat_id: int,
    payload: MessageCreate,
    user: CurrentUser,
    session: SessionDependency,
):

    owner_id = user.id
    discussion = get_chat(chat_id, user, session)
    previous_messages = discussion.messages
    stored_history = discussion.llm_history
    news_context = discussion.news_context
    previous_update = discussion.updated_at
    session.rollback()

    sent_at = utc_now()

    try:
        reply, history, news_context = from_thread.run(
            generate_reply, payload.content, stored_history, previous_messages, news_context,
        )
    except LLMNotConfigured:
        raise HTTPException(503, "Le modèle n’est pas configuré.") from None
    except AgentRunError:
        raise HTTPException(502, "Le modèle n’a pas pu répondre.") from None

    answered_at = utc_now()
    user_message = {
        "id": str(uuid4()),
        "role": "user",
        "content": payload.content,
        "created_at": sent_at.isoformat(),
    }
    assistant_message = {
        "id": str(uuid4()),
        "role": "assistant",
        "content": reply,
        "created_at": answered_at.isoformat(),
    }

    statement = (
        update(Chat)
        .where(
            Chat.id == chat_id,
            Chat.user_id == owner_id,
            Chat.updated_at == previous_update,
        )
        .values(
            messages=previous_messages + [user_message, assistant_message],
            llm_history=history,
            news_context=news_context,
            updated_at=answered_at,
        )
        .returning(Chat)
    )

    try:
        updated = session.scalars(statement).one_or_none()
        if updated is None:
            session.rollback()
            raise HTTPException(409, "La discussion a changé. Réessaie.")

        response = updated.model_copy()
        session.commit()

    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503,"Impossible d'enregistrer le message.") from None

    return response

@router.post("/{chat_id}/reviews", response_model=ReviewResponse, status_code=201)
def create_review(
    chat_id: int,
    user: CurrentUser,
    session: SessionDependency,
    payload: SubjectPreview,
) -> ReviewResponse:
    discussion = get_chat(chat_id, user, session)
    messages = discussion.messages
    owner_id = user.id
    context = discussion.news_context or {}
    articles = list(context.get("articles", []))

    for message in discussion.llm_history:
        for part in message.get("parts", []):
            if part.get("part_kind") != "tool-return" or part.get("tool_name") != "search_articles":
                continue

            content = part.get("content")
            if isinstance(content, dict) and isinstance(content.get("articles"), list):
                articles.extend(content["articles"])

    catalog = build_source_catalog(articles)
    if not catalog:
        raise HTTPException(409, "Cherche des articles dans cette discussion avant de générer une revue.")

    session.rollback()
    try:
        draft = from_thread.run(generate_review, payload.content, messages, catalog)
    except LLMNotConfigured:
        raise HTTPException(503, "Le modèle n’est pas configuré.") from None
    except AgentRunError:
        raise HTTPException(502, "Le modèle n’a pas pu générer la revue.") from None

    resolved_articles: list[ReviewArticle] = []
    for article in draft.articles:
        source = catalog.get(article.source_id)
        if source is None:
            raise HTTPException(502, "Le modèle a cité une source inconnue.")

        resolved_articles.append(
            ReviewArticle(
                source_id=article.source_id,
                summary=article.summary,
                title=source.title,
                publish_date=source.publish_date,
                url=source.url,
            )
        )

    review = Review(
        chat_id=chat_id,
        user_id=owner_id,
        topic=payload.content,
        title=draft.title,
        summary=draft.summary,
        articles=[article.model_dump(mode="json") for article in resolved_articles],
    )
    try:
        session.add(review)
        session.flush()
        response = ReviewResponse.model_validate(review)
        session.commit()
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "Impossible d'enregistrer la revue.") from None

    return response