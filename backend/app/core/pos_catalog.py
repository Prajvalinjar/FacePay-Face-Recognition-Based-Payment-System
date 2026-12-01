from dataclasses import dataclass
from typing import Dict, List, Sequence, Tuple


@dataclass(frozen=True)
class POSCatalogItem:
    sku: str
    name: str
    subtitle: str
    category: str
    price_paise: int
    symbol: str


# Authoritative server-side DemoMart catalog (fictional tax-inclusive demo prices in integer paise).
DEMOMART_CATALOG: Tuple[POSCatalogItem, ...] = (
    POSCatalogItem(sku="DM-101", name="Everyday Rice", subtitle="5 kg bag", category="Groceries", price_paise=32000, symbol="🌾"),
    POSCatalogItem(sku="DM-102", name="Sunflower Oil", subtitle="1 litre", category="Groceries", price_paise=15000, symbol="🫗"),
    POSCatalogItem(sku="DM-103", name="Tea Biscuits", subtitle="Family pack", category="Groceries", price_paise=3000, symbol="🍪"),
    POSCatalogItem(sku="DM-104", name="Whole Wheat Atta", subtitle="5 kg", category="Groceries", price_paise=24500, symbol="🥣"),
    POSCatalogItem(sku="DM-105", name="Fresh Milk", subtitle="1 litre", category="Fresh", price_paise=6600, symbol="🥛"),
    POSCatalogItem(sku="DM-106", name="Bananas", subtitle="6 pieces", category="Fresh", price_paise=4500, symbol="🍌"),
    POSCatalogItem(sku="DM-107", name="Bath Soap", subtitle="Pack of 3", category="Personal Care", price_paise=10500, symbol="🧼"),
    POSCatalogItem(sku="DM-108", name="Toothpaste", subtitle="150 g tube", category="Personal Care", price_paise=9900, symbol="🪥"),
    POSCatalogItem(sku="DM-109", name="Dish Wash Gel", subtitle="500 ml", category="Household", price_paise=9200, symbol="🧽"),
    POSCatalogItem(sku="DM-110", name="Laundry Detergent", subtitle="1 kg", category="Household", price_paise=17500, symbol="🫧"),
)

CATALOG_BY_SKU: Dict[str, POSCatalogItem] = {item.sku: item for item in DEMOMART_CATALOG}


def calculate_pos_invoice_lines(requested_items: Sequence[Tuple[str, int]]) -> Tuple[List[Dict[str, object]], int]:
    """
    Resolve and price DemoMart cart items strictly from the server catalog.
    Aggregates duplicate SKUs cleanly and rejects unknown SKUs or invalid quantities.
    """
    if not requested_items:
        raise ValueError("Invoice must contain at least one catalog item.")

    aggregated: Dict[str, int] = {}
    for raw_sku, qty in requested_items:
        sku = (raw_sku or "").strip().upper()
        if sku not in CATALOG_BY_SKU:
            raise ValueError(f"Unknown DemoMart SKU '{raw_sku}'.")
        if qty < 1 or qty > 99:
            raise ValueError(f"Invalid quantity {qty} for SKU '{sku}' (must be between 1 and 99).")
        new_qty = aggregated.get(sku, 0) + qty
        if new_qty > 99:
            raise ValueError(f"Combined quantity for SKU '{sku}' cannot exceed 99.")
        aggregated[sku] = new_qty

    lines: List[Dict[str, object]] = []
    total_paise = 0
    for sku, qty in aggregated.items():
        product = CATALOG_BY_SKU[sku]
        line_total = product.price_paise * qty
        total_paise += line_total
        lines.append({
            "sku": product.sku,
            "name": product.name,
            "subtitle": product.subtitle,
            "unit_price_paise": product.price_paise,
            "quantity": qty,
            "line_total_paise": line_total,
        })

    if total_paise <= 0:
        raise ValueError("Computed invoice total must be positive.")

    return lines, total_paise
