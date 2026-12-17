from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user
from models.conveyor_type import ConveyorType
from models.user import User
from schemas.common import ConveyorTypeOut

router = APIRouter(prefix="/conveyor-types", tags=["conveyor-types"])


@router.get("", response_model=list[ConveyorTypeOut])
def list_conveyor_types(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ConveyorTypeOut]:
    rows = db.scalars(select(ConveyorType).order_by(ConveyorType.id)).all()
    return [ConveyorTypeOut.model_validate(r) for r in rows]
