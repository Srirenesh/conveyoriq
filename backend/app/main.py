from contextlib import asynccontextmanager
import logging
import socket

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from api.router import api_router
from app.config import get_settings
from app.database import get_engine, get_session_factory
from app.security import is_default_secret
from app.seed import seed_reference_data
from models import Base

logger = logging.getLogger("conveyoriq")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        if request.url.path.startswith(("/api/v1/auth", "/api/v1/users", "/api/v1/audit-logs")):
            response.headers["Cache-Control"] = "no-store"
        response.headers.setdefault("X-Served-By", socket.gethostname())
        return response


def create_app(*, init_db_on_startup: bool | None = None) -> FastAPI:
    settings = get_settings()
    should_init_db = (
        settings.run_db_init_on_startup if init_db_on_startup is None else init_db_on_startup
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        if settings.environment.lower() == "production" and is_default_secret(settings.jwt_secret_key):
            logger.critical(
                "SECURITY WARNING: Production server is running with default/weak JWT_SECRET_KEY. "
                "Set a unique 32+ character secret in .env immediately."
            )
        if should_init_db:
            Base.metadata.create_all(bind=get_engine())
            with get_session_factory()() as db:
                seed_reference_data(db)
        yield

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"detail": f"Internal server error: {type(exc).__name__}"},
        )

    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=(
            r"^(https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+"
            r"|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?|(app|capacitor)://.*|null)$"
        ),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router)
    return app


app = create_app()
