from collections.abc import Iterable
from datetime import UTC, datetime

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    ValidationError,
    field_validator,
)

from src.news import NewsArticle


class ReviewRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    topic: str = Field(min_length=3, max_length=200)

class ReviewArticleDraft(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    source_id: str = Field(pattern=r"^S[1-9][0-9]*$")
    summary: str = Field(min_length=1)

class ReviewDraft(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=1, max_length=160)
    summary: str = Field(min_length=1)
    articles: list[ReviewArticleDraft] = Field(min_length=1, max_length=8)


class ReviewArticle(ReviewArticleDraft):
    title: str
    publish_date: datetime
    url: HttpUrl


class ReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chat_id: int
    topic: str
    title: str
    summary: str
    articles: list[ReviewArticle]
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def normalize_created_at(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def build_source_catalog(items: Iterable[object]) -> dict[str, NewsArticle]:
    catalog: dict[str, NewsArticle] = {}
    urls: set[str] = set()

    for item in items:
        try:
            article = NewsArticle.model_validate(item)
        except ValidationError:
            continue

        url = str(article.url)
        if url in urls:
            continue

        urls.add(url)
        catalog[f"S{len(catalog) + 1}"] = article

    return catalog
