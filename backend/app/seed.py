from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.security import hash_password
from models.commercial import CostRate
from models.conveyor_type import ConveyorType
from models.role import Role
from models.user import User
from models.workspace import AppSetting

DEFAULT_ROLES: list[dict] = [
    {
        "name": "Administrator",
        "description": "Full system, security, user, and configuration administration.",
        "permissions": ["*"],
    },
    {
        "name": "Design Engineer",
        "description": "Engineering calculations, CAD generation, BOM authoring, and technical approvals.",
        "permissions": [
            "projects:read",
            "projects:write",
            "engineering:run",
            "engineering:approve",
            "cad:generate",
            "bom:write",
        ],
    },
    {
        "name": "Sales Executive",
        "description": "Customer, enquiry, project intake, and quotation preparation.",
        "permissions": [
            "customers:write",
            "enquiries:write",
            "projects:read",
            "projects:write",
            "quotations:write",
        ],
    },
    {
        "name": "Inventory Manager",
        "description": "Component catalogue, stock ledger, material reservations, and suppliers.",
        "permissions": [
            "catalogue:write",
            "inventory:write",
            "suppliers:write",
            "bom:read",
        ],
    },
    {
        "name": "Production Manager",
        "description": "Production order release tracking, shop floor scheduling, and manufacturing readiness.",
        "permissions": [
            "projects:read",
            "bom:read",
            "cad:read",
            "production:write",
        ],
    },
    {
        "name": "Management",
        "description": "Executive oversight, pricing margin review, quotation and release approvals.",
        "permissions": [
            "projects:read",
            "costing:read",
            "quotations:approve",
            "approvals:decide",
            "reports:read",
            "audit:read",
        ],
    },
]

DEFAULT_CONVEYOR_TYPES: list[dict] = [
    {
        "code": "belt",
        "name": "Belt Conveyor",
        "description": "Flat, troughed, incline, or cleated belt conveyors for bulk and unit loads.",
        "default_parameters": {"length_mm": 5000, "width_mm": 600, "height_mm": 900, "speed_m_per_min": 18},
    },
    {
        "code": "roller",
        "name": "Roller Conveyor",
        "description": "Gravity and powered roller conveyors for cartons, pallets, and totes.",
        "default_parameters": {"length_mm": 4000, "width_mm": 600, "roller_pitch_mm": 100, "height_mm": 850},
    },
    {
        "code": "screw",
        "name": "Screw Conveyor",
        "description": "Auger / helical screw conveyors for powders, granules, and bulk solids.",
        "default_parameters": {"length_mm": 3500, "screw_diameter_mm": 250, "pitch_mm": 200, "incline_deg": 0},
    },
    {
        "code": "chain",
        "name": "Chain Conveyor",
        "description": "Heavy-duty slat, drag, or multi-strand chain conveyors for pallets and high loads.",
        "default_parameters": {"length_mm": 6000, "width_mm": 1000, "strands": 2, "height_mm": 750},
    },
    {
        "code": "modular",
        "name": "Modular Conveyor",
        "description": "Plastic modular belt conveyors for washdown, curves, and food/packaging lines.",
        "default_parameters": {"length_mm": 4500, "width_mm": 450, "height_mm": 900, "curve_deg": 0},
    },
    {
        "code": "assembly-line",
        "name": "Assembly Line Conveyor",
        "description": "Indexed or continuous workstation assembly conveyors with operator ergonomics.",
        "default_parameters": {"length_mm": 12000, "width_mm": 700, "stations": 6, "height_mm": 880},
    },
    {
        "code": "custom",
        "name": "Custom Conveyor Configuration",
        "description": "Special-purpose engineered conveyor profile with custom parameters and frames.",
        "default_parameters": {"length_mm": 5000, "width_mm": 600, "height_mm": 900},
    },
    {
        "code": "integrated-system",
        "name": "Integrated Production System",
        "description": "Multi-conveyor interconnected line with transfers, diverters, and system controls.",
        "default_parameters": {"sections": 2, "total_length_mm": 15000},
    },
]


DEFAULT_COST_RATES: list[dict] = [
    {"rate_key": "raw_material_per_kg", "label": "Structural Steel Raw Material Rate", "unit": "INR/kg", "rate_value": 85.0},
    {"rate_key": "fabrication_per_hour", "label": "Sheet & Frame Fabrication Rate", "unit": "INR/hr", "rate_value": 650.0},
    {"rate_key": "welding_per_hour", "label": "MIG/TIG Welding Rate", "unit": "INR/hr", "rate_value": 700.0},
    {"rate_key": "machining_per_hour", "label": "CNC / Lathe Machining Rate", "unit": "INR/hr", "rate_value": 900.0},
    {"rate_key": "painting_per_sqm", "label": "Powder Coat / Epoxy Painting Rate", "unit": "INR/sqm", "rate_value": 420.0},
    {"rate_key": "assembly_per_hour", "label": "Mechanical Assembly Rate", "unit": "INR/hr", "rate_value": 550.0},
    {"rate_key": "labour_per_hour", "label": "Shop Floor Direct Labour Rate", "unit": "INR/hr", "rate_value": 450.0},
    {"rate_key": "engineering_per_hour", "label": "Design & CAD Engineering Rate", "unit": "INR/hr", "rate_value": 1200.0},
    {"rate_key": "packaging_flat", "label": "Industrial Crating & Packaging", "unit": "INR/lot", "rate_value": 4500.0},
    {"rate_key": "transportation_flat", "label": "Freight & Site Dispatch Allowance", "unit": "INR/lot", "rate_value": 8500.0},
    {"rate_key": "overhead_pct", "label": "Factory Overhead Percentage", "unit": "%", "rate_value": 12.0},
    {"rate_key": "profit_pct", "label": "Target Profit Margin Percentage", "unit": "%", "rate_value": 18.0},
    {"rate_key": "tax_pct", "label": "Applicable GST / Tax Percentage", "unit": "%", "rate_value": 18.0},
]


def seed_reference_data(db: Session) -> None:
    settings = get_settings()

    existing_roles = {r.name: r for r in db.scalars(select(Role)).all()}
    for role_data in DEFAULT_ROLES:
        if role_data["name"] not in existing_roles:
            role = Role(**role_data)
            db.add(role)
            db.flush()
            existing_roles[role.name] = role

    existing_types = {ct.code for ct in db.scalars(select(ConveyorType)).all()}
    for ct_data in DEFAULT_CONVEYOR_TYPES:
        if ct_data["code"] not in existing_types:
            db.add(ConveyorType(**ct_data))

    existing_rates = {cr.rate_key for cr in db.scalars(select(CostRate)).all()}
    for rate_data in DEFAULT_COST_RATES:
        if rate_data["rate_key"] not in existing_rates:
            db.add(CostRate(**rate_data))

    admin_exists = db.scalar(
        select(User).where(User.username == settings.bootstrap_admin_username)
    )
    if admin_exists is None:
        admin_role = existing_roles["Administrator"]
        db.add(
            User(
                username=settings.bootstrap_admin_username,
                email=settings.bootstrap_admin_email,
                full_name="System Administrator",
                password_hash=hash_password(settings.bootstrap_admin_password),
                role_id=admin_role.id,
                is_active=True,
            )
        )

    if db.get(AppSetting, "default") is None:
        db.add(AppSetting(key="default"))

    db.commit()
