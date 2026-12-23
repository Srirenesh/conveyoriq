from fastapi import APIRouter

from api.ai import router as ai_router
from api.attachments import router as attachments_router
from api.audit import router as audit_router
from api.auth import router as auth_router
from api.cad import router as cad_router
from api.commercial import router as commercial_router
from api.conveyor_types import router as conveyor_types_router
from api.customers import router as customers_router
from api.engineering import router as engineering_router
from api.enquiries import router as enquiries_router
from api.health import router as health_router
from api.projects import router as projects_router
from api.supply import router as supply_router
from api.updates import router as updates_router
from api.users import router as users_router
from api.workspace import router as workspace_router
from api.ws import router as ws_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health_router)
api_router.include_router(auth_router)
api_router.include_router(users_router)
api_router.include_router(conveyor_types_router)
api_router.include_router(customers_router)
api_router.include_router(enquiries_router)
api_router.include_router(projects_router)
api_router.include_router(attachments_router)
api_router.include_router(engineering_router)
api_router.include_router(cad_router)
api_router.include_router(ai_router)
api_router.include_router(supply_router)
api_router.include_router(commercial_router)
api_router.include_router(audit_router)
api_router.include_router(updates_router)
api_router.include_router(workspace_router)
api_router.include_router(ws_router)
