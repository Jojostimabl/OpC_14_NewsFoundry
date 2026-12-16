from collections.abc import Iterable
from datetime import UTC, datetime, timedelta

import httpx
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, ValidationError


class NewsUnavailable(RuntimeError):
    """Raised when news cannot be retrieved from the API."""

class NewsArticle(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="ignore")

    title: str = Field(min_length=1)
    publish_date: datetime
    summary: str | None = None
    url: HttpUrl

def _select_articles(items: Iterable[object], limit: int) -> list[NewsArticle]:
    articles: list[NewsArticle] = []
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
        articles.append(article)
        if len(articles) == limit:
            break

    return articles


def parse_top_news(data: object) -> list[NewsArticle]:
    if not isinstance(data, dict) or not isinstance(data.get("top_news"), list):
        raise NewsUnavailable("Réponse inattendue de WorldNewsAPI.")

    items: list[object] = []
    for group in data["top_news"]:
        if isinstance(group, dict) and isinstance(group.get("news"), list):
            items.extend(group["news"])

    return _select_articles(items, limit=8)

async def _request_news(
        api_key: str, endpoint: str, params: dict[str, str | int]
) -> object:
    api_key = api_key.strip()
    if not api_key:
        raise NewsUnavailable("Clé API manquante pour WorldNewsAPI.")

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"https://api.worldnewsapi.com/{endpoint}",
                params=params,
                headers={"x-api-key": api_key},
            )
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise NewsUnavailable("Actualités temporairement indisponibles.") from None

async def fetch_top_news(api_key: str) -> list[NewsArticle]:
    data = await _request_news(
        api_key,
        "top-news",
        {"source-country": "fr", "language": "fr", "max-news-per-cluster": 1},
    )
    return parse_top_news(data)

async def fetch_search_news(
        api_key: str, query: str, days: int = 7
) -> list[NewsArticle]:
    query = query.strip()
    if not 3 <= len(query)<= 100:
        raise ValueError("Saisis entre 3 et 100 caractères.")
    if not 1 <= days <= 30:
        raise ValueError("La période doit être comprise entre 1 et 30 jours.")

    earliest = datetime.now(UTC) - timedelta(days=days)

    data = await _request_news(
        api_key,
        "search-news",
        {
            "text": query,
            "source-country": "fr",
            "language": "fr",
            "earliest-publish-date": earliest.strftime("%Y-%m-%d %H:%M:%S"),
            "sort": "publish-time",
            "sort-direction": "DESC",
            "number": 5,
        }
    )

    if not isinstance(data, dict) or not isinstance(data.get("news"), list):
        raise NewsUnavailable("Réponse inattendue de WorldNewsAPI.")
    return _select_articles(data["news"], limit=5)