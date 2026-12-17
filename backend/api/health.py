from datetime import UTC, datetime

from fastapi import APIRouter, Depends
import redis
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from schemas.common import HealthOut

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthOut)
def health_check(db: Session = Depends(get_db)) -> HealthOut:
    settings = get_settings()

    db_status = "connected"
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"

    redis_status = "unavailable"
    try:
        client = redis.Redis.from_url(settings.redis_url, socket_connect_timeout=0.5, socket_timeout=0.5)
        if client.ping():
            redis_status = "connected"
        client.close()
    except Exception:
        redis_status = "unavailable"

    overall = "ok" if db_status == "connected" else "degraded"
    return HealthOut(
        status=overall,
        service=settings.app_name,
        version=settings.app_version,
        database=db_status,
        redis=redis_status,
        timestamp=datetime.now(UTC),
    )
