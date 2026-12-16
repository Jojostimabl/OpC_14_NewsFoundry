from fastapi import APIRouter, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import select

from src.auth import CurrentUser, SessionDependency
from src.models import Review
from src.reviews import ReviewResponse

router = APIRouter(prefix="/reviews", tags=["Revues de presse"])


@router.get("", response_model=list[ReviewResponse])
def list_reviews(user: CurrentUser, session: SessionDependency):
    statement = (
        select(Review)
        .where(Review.user_id == user.id)
        .order_by(Review.created_at.desc(), Review.id.desc())
    )
    try:
        return session.exec(statement).all()
    except SQLAlchemyError:
        raise HTTPException(503, "Impossible de récupérer les revues.") from None
