from datetime import UTC, datetime
from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect, status
import jwt
from sqlalchemy.orm import Session

from app.database import get_db
from app.security import decode_token
from models.user import User

router = APIRouter(tags=["websocket"])


@router.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    token: str | None = None,
    db: Session = Depends(get_db),
) -> None:
    if not token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
    except jwt.PyJWTError:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    user = db.get(User, payload.get("sub"))
    token_ver = payload.get("ver")
    if user is None or not user.is_active or (token_ver is not None and token_ver != user.version):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await websocket.accept()
    await websocket.send_json(
        {
            "type": "connected",
            "user_id": payload.get("sub"),
            "role": payload.get("role"),
            "timestamp": datetime.now(UTC).isoformat(),
        }
    )
    try:
        while True:
            message = await websocket.receive_json()
            if message.get("type") == "ping":
                await websocket.send_json(
                    {"type": "pong", "timestamp": datetime.now(UTC).isoformat()}
                )
    except WebSocketDisconnect:
        return
