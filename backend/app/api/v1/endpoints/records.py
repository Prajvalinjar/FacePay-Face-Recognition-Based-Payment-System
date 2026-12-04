import math
from typing import Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import String, cast, func, or_, select
from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.biometric import BiometricTemplate, Enrollment
from backend.app.db.models.identification import IdentificationLog
from backend.app.db.models.audit import AuditLog
from backend.app.schemas.records import Item, Page, SettingsResponse

router = APIRouter(tags=["Directory Records"])

def iso_ts(dt: Optional[datetime]) -> str:
    if dt is None:
        return datetime.now(timezone.utc).isoformat()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()

_DEFAULT_ADMIN_SETTINGS = {
    "workspace": "FacePay Operations Console",
    "pageSize": 10,
}


async def _load_persisted_settings(db: AsyncSession) -> dict:
    row = (
        await db.execute(
            select(AuditLog)
            .where(
                AuditLog.action == "admin.settings_updated",
                AuditLog.resource_type == "settings",
                AuditLog.resource_id == "global",
            )
            .order_by(AuditLog.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if row and isinstance(row.details, dict):
        ws = str(row.details.get("workspace") or _DEFAULT_ADMIN_SETTINGS["workspace"]).strip()
        try:
            ps = int(row.details.get("pageSize", _DEFAULT_ADMIN_SETTINGS["pageSize"]))
        except (TypeError, ValueError):
            ps = _DEFAULT_ADMIN_SETTINGS["pageSize"]
        return {
            "workspace": ws[:80] if len(ws) >= 2 else _DEFAULT_ADMIN_SETTINGS["workspace"],
            "pageSize": max(5, min(50, ps)),
        }
    return dict(_DEFAULT_ADMIN_SETTINGS)


@router.get("/settings", response_model=SettingsResponse)
async def get_settings(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cfg = await _load_persisted_settings(db)
    return SettingsResponse(**cfg)


@router.patch("/settings", response_model=SettingsResponse)
async def update_settings(
    req: dict,
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    cfg = await _load_persisted_settings(db)
    if "workspace" in req:
        ws = str(req["workspace"] or "").strip()
        if len(ws) < 2 or len(ws) > 80:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Workspace name must be between 2 and 80 characters.",
            )
        cfg["workspace"] = ws
    if "pageSize" in req:
        try:
            ps = int(req["pageSize"])
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Records per page must be a valid integer between 5 and 50.",
            )
        if ps < 5 or ps > 50:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Records per page must be between 5 and 50.",
            )
        cfg["pageSize"] = ps

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="admin.settings_updated",
            resource_type="settings",
            resource_id="global",
            details={"workspace": cfg["workspace"], "pageSize": cfg["pageSize"]},
        )
    )
    await db.commit()
    return SettingsResponse(**cfg)

@router.get("/records/{resource}", response_model=Page)
async def get_records(
    resource: str,
    q: Optional[str] = Query(default=""),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    sort: Optional[str] = Query(default="newest"),
    page: int = Query(default=1, ge=1),
    size: int = Query(default=10, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if resource in {"users", "owners", "audit"} and current_user.role != "admin":
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": f"Access denied for resource '{resource}'"})
    if resource in {"stores", "devices", "identifications"} and current_user.role not in {"admin", "store"}:
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": f"Access denied for resource '{resource}'"})
    if resource in {"enrollments", "templates"} and current_user.role not in {"admin", "agent", "user"}:
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": f"Access denied for resource '{resource}'"})
    items: list[Item] = []
    total = 0

    # Clean query parameters
    query_str = (q or "").strip()
    status_val = (status_filter or "").strip()
    sort_val = (sort or "newest").strip().lower()

    if resource == "users":
        stmt = select(User).where(User.role == "user")
        if query_str:
            stmt = stmt.where(or_(User.name.ilike(f"%{query_str}%"), User.email.ilike(f"%{query_str}%")))
        if status_val:
            stmt = stmt.where(func.lower(User.status) == status_val.lower())
        
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        if sort_val == "name":
            stmt = stmt.order_by(User.name.asc())
        elif sort_val == "oldest":
            stmt = stmt.order_by(User.created_at.asc())
        else:
            stmt = stmt.order_by(User.created_at.desc())

        stmt = stmt.offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        for u in rows:
            items.append(Item(
                id=u.id,
                name=u.name,
                detail=u.email,
                status=u.status.capitalize() if u.status else "Active",
                created=iso_ts(u.created_at)
            ))

    elif resource == "stores":
        stmt = select(Store)
        if current_user.role == "store":
            stmt = stmt.where(Store.owner_id == current_user.id)
        if query_str:
            stmt = stmt.where(Store.name.ilike(f"%{query_str}%"))
        if status_val:
            stmt = stmt.where(func.lower(Store.status) == status_val.lower())
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        if sort_val == "name":
            stmt = stmt.order_by(Store.name.asc())
        elif sort_val == "oldest":
            stmt = stmt.order_by(Store.created_at.asc())
        else:
            stmt = stmt.order_by(Store.created_at.desc())

        stmt = stmt.offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        for s in rows:
            items.append(Item(
                id=s.id,
                name=s.name,
                detail=s.address or "Registered Store",
                status=s.status,
                created=iso_ts(s.created_at),
                userId=s.owner_id
            ))

    elif resource == "owners":
        stmt = select(User).where(User.role == "store")
        if query_str:
            stmt = stmt.where(or_(User.name.ilike(f"%{query_str}%"), User.email.ilike(f"%{query_str}%")))
        if status_val:
            stmt = stmt.where(func.lower(User.status) == status_val.lower())
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        if sort_val == "name":
            stmt = stmt.order_by(User.name.asc())
        elif sort_val == "oldest":
            stmt = stmt.order_by(User.created_at.asc())
        else:
            stmt = stmt.order_by(User.created_at.desc())

        stmt = stmt.offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        for o in rows:
            items.append(Item(
                id=o.id,
                name=o.name,
                detail=o.email,
                status=o.status.capitalize() if o.status else "Active",
                created=iso_ts(o.created_at)
            ))

    elif resource == "devices":
        stmt = select(Device)
        if current_user.role == "store":
            owned_store_ids = (
                await db.execute(select(Store.id).where(Store.owner_id == current_user.id))
            ).scalars().all()
            if not owned_store_ids:
                return Page(items=[], total=0, page=page, pages=1)
            stmt = stmt.where(Device.store_id.in_(owned_store_ids))
        if query_str:
            stmt = stmt.where(Device.name.ilike(f"%{query_str}%"))
        if status_val:
            stmt = stmt.where(func.lower(Device.status) == status_val.lower())
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        if sort_val == "name":
            stmt = stmt.order_by(Device.name.asc())
        elif sort_val == "oldest":
            stmt = stmt.order_by(Device.created_at.asc())
        else:
            stmt = stmt.order_by(Device.created_at.desc())

        stmt = stmt.offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        seen_device_ids = set()
        for d in rows:
            if d.id not in seen_device_ids:
                seen_device_ids.add(d.id)
                items.append(Item(
                    id=d.id,
                    name=d.name,
                    detail=d.device_type,
                    status=d.status,
                    created=iso_ts(d.created_at),
                    storeId=d.store_id
                ))

    elif resource == "identifications":
        stmt = select(IdentificationLog)
        if current_user.role == "store":
            # Filter by stores owned by current store user
            store_res = await db.execute(select(Store.id).where(Store.owner_id == current_user.id))
            store_ids = store_res.scalars().all()
            if store_ids:
                stmt = stmt.where(IdentificationLog.store_id.in_(store_ids))
        if status_filter:
            stmt = stmt.where(IdentificationLog.status == status_filter)
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        stmt = stmt.order_by(IdentificationLog.created_at.desc()).offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        for id_log in rows:
            name_val = "Unknown user"
            if id_log.user_id:
                u_res = await db.execute(select(User.name).where(User.id == id_log.user_id))
                u_name = u_res.scalar_one_or_none()
                if u_name:
                    name_val = u_name
            items.append(Item(
                id=id_log.id,
                name=name_val,
                detail=f"Device {id_log.device_id}",
                status=id_log.status,
                created=iso_ts(id_log.created_at),
                storeId=id_log.store_id,
                deviceId=id_log.device_id,
                userId=id_log.user_id,
                score=id_log.match_score
            ))

    elif resource == "enrollments":
        stmt = select(Enrollment, User).join(User, Enrollment.user_id == User.id)
        if current_user.role == "user":
            stmt = stmt.where(Enrollment.user_id == current_user.id)
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        stmt = stmt.order_by(Enrollment.created_at.desc()).offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).all()
        for enr, u in rows:
            items.append(Item(
                id=enr.id,
                name=u.name,
                detail=f"{enr.accepted_samples}/{enr.required_samples} frames",
                status=enr.status.capitalize(),
                created=iso_ts(enr.created_at),
                userId=enr.user_id
            ))

    elif resource == "templates":
        stmt = select(BiometricTemplate, User).join(User, BiometricTemplate.user_id == User.id)
        if current_user.role == "user":
            stmt = stmt.where(BiometricTemplate.user_id == current_user.id)
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        stmt = stmt.order_by(BiometricTemplate.created_at.desc()).offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).all()
        for tmpl, u in rows:
            items.append(Item(
                id=tmpl.id,
                name=u.name,
                detail=f"Template v{tmpl.version} (AES-256)",
                status=tmpl.status,
                created=iso_ts(tmpl.created_at),
                userId=tmpl.user_id,
                version=tmpl.version
            ))

    elif resource == "audit":
        stmt = select(AuditLog)
        if query_str:
            stmt = stmt.where(
                or_(
                    AuditLog.action.ilike(f"%{query_str}%"),
                    AuditLog.resource_type.ilike(f"%{query_str}%"),
                    cast(AuditLog.details, String).ilike(f"%{query_str}%"),
                )
            )
            
        count_res = await db.execute(select(func.count()).select_from(stmt.subquery()))
        total = count_res.scalar_one()
        
        stmt = stmt.order_by(AuditLog.created_at.desc()).offset((page - 1) * size).limit(size)
        rows = (await db.execute(stmt)).scalars().all()
        for a in rows:
            detail_val = a.details if isinstance(a.details, str) else str(a.details or "Audit log entry")
            items.append(Item(
                id=a.id,
                name=a.action or "Event",
                detail=detail_val,
                status="Logged",
                created=iso_ts(a.created_at),
                userId=getattr(a, "actor_id", None)
            ))

    pages = max(1, math.ceil(total / size)) if total > 0 else 1
    return Page(
        items=items,
        total=total,
        page=page,
        pages=pages
    )

@router.post("/records/{resource}", response_model=Item)
async def create_record(
    resource: str,
    req: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    import uuid
    from backend.app.core.security import hash_password
    if resource in {"users", "owners"} and current_user.role != "admin":
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": f"Admin privileges required to create {resource}"})
    if resource in {"stores", "devices"} and current_user.role not in {"admin", "store"}:
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": f"Store or Admin privileges required to create {resource}"})
    now = datetime.now(timezone.utc)
    if resource == "users":
        u_id = f"USR-{uuid.uuid4().hex[:8].upper()}"
        new_u = User(
            id=u_id,
            name=req.get("name", "New User"),
            email=req.get("email") or req.get("detail", f"{uuid.uuid4().hex[:6]}@facepay.local"),
            password_hash=hash_password("UserPass123!"),
            role="user",
            status="active"
        )
        db.add(new_u)
        await db.commit()
        return Item(
            id=new_u.id,
            name=new_u.name,
            detail=new_u.email,
            status="Active",
            created=iso_ts(now)
        )
    elif resource == "owners":
        o_id = f"USR-STORE-{uuid.uuid4().hex[:6].upper()}"
        new_o = User(
            id=o_id,
            name=req.get("name", "New Store Owner"),
            email=req.get("email") or req.get("detail", f"{uuid.uuid4().hex[:6]}@facepay.local"),
            password_hash=hash_password("StorePass123!"),
            role="store",
            status="active"
        )
        db.add(new_o)
        await db.commit()
        return Item(
            id=new_o.id,
            name=new_o.name,
            detail=new_o.email,
            status="Active",
            created=iso_ts(now)
        )
    elif resource == "stores":
        s_id = f"STR-{uuid.uuid4().hex[:6].upper()}"
        new_s = Store(
            id=s_id,
            owner_id=current_user.id,
            name=req.get("name", "New Store"),
            address=req.get("detail", "Store Address"),
            status="Active"
        )
        db.add(new_s)
        await db.commit()
        return Item(
            id=new_s.id,
            name=new_s.name,
            detail=new_s.address,
            status=new_s.status,
            created=iso_ts(now),
            userId=current_user.id
        )
    elif resource == "devices":
        requested_store_id = (req.get("storeId") or "").strip()
        target_store: Optional[Store] = None
        if requested_store_id:
            target_store = (
                await db.execute(select(Store).where(Store.id == requested_store_id))
            ).scalar_one_or_none()
            if not target_store:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "STORE_NOT_FOUND", "message": f"Store '{requested_store_id}' not found"},
                )
            if current_user.role == "store" and target_store.owner_id != current_user.id:
                raise HTTPException(
                    status_code=403,
                    detail={"code": "FORBIDDEN", "message": "Cannot register a device on another merchant's store"},
                )
        elif current_user.role == "store":
            owned_stores = (
                await db.execute(
                    select(Store)
                    .where(Store.owner_id == current_user.id)
                    .order_by(Store.created_at.asc())
                )
            ).scalars().all()
            active_owned = [s for s in owned_stores if (s.status or "").lower() == "active"]
            target_store = active_owned[0] if active_owned else (owned_stores[0] if owned_stores else None)
            if not target_store:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "STORE_NOT_FOUND", "message": "No store profile found for merchant account"},
                )
        else:
            raise HTTPException(
                status_code=400,
                detail={"code": "STORE_REQUIRED", "message": "storeId is required to register a device"},
            )

        if (target_store.status or "").lower() != "active":
            raise HTTPException(
                status_code=403,
                detail={"code": "STORE_NOT_ACTIVE", "message": f"Store '{target_store.name}' must be Active to register a device"},
            )

        custom_id = req.get("id")
        if custom_id:
            existing_dev = await db.execute(select(Device).where(Device.id == custom_id))
            if existing_dev.scalar_one_or_none():
                raise HTTPException(status_code=400, detail=f"Device with ID '{custom_id}' is already registered")
            d_id = custom_id
        else:
            d_id = f"DEV-{uuid.uuid4().hex[:6].upper()}"
        new_d = Device(
            id=d_id,
            store_id=target_store.id,
            name=req.get("name", "New Scanner"),
            device_type=req.get("detail", "browser-rgb"),
            status="Active"
        )
        db.add(new_d)
        await db.commit()
        return Item(
            id=new_d.id,
            name=new_d.name,
            detail=new_d.device_type,
            status=new_d.status,
            created=iso_ts(now),
            storeId=new_d.store_id
        )
    return Item(
        id=f"ITEM-{uuid.uuid4().hex[:6].upper()}",
        name=req.get("name", "New Item"),
        detail=req.get("detail", ""),
        status="Active",
        created=iso_ts(now)
    )

@router.patch("/records/{resource}/{record_id}", response_model=Item)
async def update_record(
    resource: str,
    record_id: str,
    req: dict,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    if resource in ["users", "owners"]:
        if current_user.role != "admin":
            raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Admin privileges required to update accounts"})
        u_res = await db.execute(select(User).where(User.id == record_id))
        u = u_res.scalar_one_or_none()
        if not u:
            raise HTTPException(status_code=404, detail=f"User '{record_id}' not found")
        prev_status = u.status
        if "name" in req: u.name = req["name"]
        if "detail" in req: u.email = str(req["detail"]).strip().lower()
        if "status" in req: u.status = str(req["status"]).strip().lower()
        db.add(AuditLog(
            actor_id=current_user.id,
            action="admin.account_updated",
            resource_type="user",
            resource_id=u.id,
            details={"previous_status": prev_status, "new_status": u.status, "role": u.role},
        ))
        await db.commit()
        return Item(
            id=u.id,
            name=u.name,
            detail=u.email,
            status=u.status.capitalize() if u.status else "Active",
            created=iso_ts(u.created_at)
        )
    elif resource == "stores":
        if current_user.role not in {"admin", "store"}:
            raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Access denied"})
        s_res = await db.execute(select(Store).where(Store.id == record_id))
        s = s_res.scalar_one_or_none()
        if not s:
            raise HTTPException(status_code=404, detail=f"Store '{record_id}' not found")
        if current_user.role == "store" and s.owner_id != current_user.id:
            raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Cannot modify another owner's store"})
        if "name" in req: s.name = req["name"]
        if "detail" in req: s.address = req["detail"]
        if "status" in req and current_user.role == "admin": s.status = req["status"]
        if "userId" in req and current_user.role == "admin": s.owner_id = req["userId"]
        await db.commit()
        return Item(
            id=s.id,
            name=s.name,
            detail=s.address or "",
            status=s.status,
            created=iso_ts(s.created_at),
            userId=s.owner_id
        )
    elif resource == "devices":
        if current_user.role not in {"admin", "store"}:
            raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Access denied"})
        d_res = await db.execute(select(Device).where(Device.id == record_id))
        d = d_res.scalar_one_or_none()
        if not d:
            raise HTTPException(status_code=404, detail=f"Device '{record_id}' not found")
        if current_user.role == "store":
            owned = await db.execute(select(Store.id).where(Store.id == d.store_id, Store.owner_id == current_user.id))
            if not owned.scalar_one_or_none():
                raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Cannot modify another store's device"})
        if "name" in req: d.name = req["name"]
        if "detail" in req: d.device_type = req["detail"]
        if "status" in req: d.status = req["status"]
        if "storeId" in req and current_user.role == "admin": d.store_id = req["storeId"]
        await db.commit()
        return Item(
            id=d.id,
            name=d.name,
            detail=d.device_type,
            status=d.status,
            created=iso_ts(d.created_at),
            storeId=d.store_id
        )
    return Item(
        id=record_id,
        name=req.get("name", "Updated"),
        detail=req.get("detail", ""),
        status=req.get("status", "Active"),
        created=iso_ts(now)
    )
