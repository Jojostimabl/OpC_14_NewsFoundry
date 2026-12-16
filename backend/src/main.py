"""Socle FastAPI : démarrage DB, CORS local et état de disponibilité."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session

from src.auth import router as auth_router
from src.chats import router as chats_router
from src.config import get_settings
from src.database import get_engine, init_db
from src.review_routes import router as reviews_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield
    get_engine().dispose()


app = FastAPI(title="NewsFoundry API", version="0.2.0", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(chats_router)
app.include_router(reviews_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/")
def hello():
    return {"service": "NewsFoundry", "message": "API disponible"}


@app.get("/health")
def health():
    try:
        with Session(get_engine()) as session:
            session.exec(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database unavailable") from None
    return {"status": "ready", "database": "connected"}
