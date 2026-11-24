from pydantic import BaseModel
from typing import Optional, List

class Item(BaseModel):
    id: str
    name: str
    detail: str
    status: str
    created: str
    storeId: Optional[str] = None
    deviceId: Optional[str] = None
    userId: Optional[str] = None
    score: Optional[float] = None
    version: Optional[int] = None

class Page(BaseModel):
    items: List[Item]
    total: int
    page: int
    pages: int

class Point(BaseModel):
    label: str
    matched: int
    unknown: int

class DashboardResponse(BaseModel):
    date: str
    checks: int
    matched: int
    users: int
    active: int
    devices: int
    enrolled: int
    series: List[Point] = []
    previousChecks: int = 0
    recent: List[Item] = []
    fleet: List[Item] = []

class SettingsResponse(BaseModel):
    workspace: str
    pageSize: int
