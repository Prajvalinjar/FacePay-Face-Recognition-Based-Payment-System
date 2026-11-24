
from pathlib import Path
import cv2
import pandas as pd

# Change this path if your dataset is stored elsewhere.
DATASET = Path("ml_engine/dataset/SCUT_PV_v1")

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff"}

print("\n========== PALMPASS DATASET INSPECTION ==========")

if not DATASET.exists():
    raise FileNotFoundError(
        f"Dataset folder not found: {DATASET.resolve()}"
    )

print("\nDataset location:", DATASET.resolve())

# Show directory structure
print("\nTop-level contents:")
for item in DATASET.iterdir():
    print(" -", item.name)

# Count images and inspect dimensions
image_files = [
    p for p in DATASET.rglob("*")
    if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
]

print("\nTotal image files:", len(image_files))

records = []

for path in image_files:
    image = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)

    if image is None:
        print("Unreadable image:", path)
        continue

    height, width = image.shape[:2]

    records.append({
        "filename": path.name,
        "folder": str(path.parent),
        "width": width,
        "height": height,
        "shape": str(image.shape),
        "dtype": str(image.dtype)
    })

df = pd.DataFrame(records)

if not df.empty:
    print("\nImage dimensions:")
    print(df.groupby(["width", "height"]).size())

    print("\nImages by folder:")
    print(df.groupby("folder").size())

    report_dir = DATASET / "inspection_report"
    report_dir.mkdir(exist_ok=True)

    report_path = report_dir / "image_inventory.csv"
    df.to_csv(report_path, index=False)

    print("\nInventory saved:", report_path)

# Inspect CSV files
print("\n========== CSV FILES ==========")

csv_files = list(DATASET.rglob("*.csv"))

for csv_file in csv_files:
    print("\nCSV:", csv_file)
    try:
        table = pd.read_csv(csv_file)
        print("Rows:", len(table))
        print("Columns:", list(table.columns))
        print(table.head(3).to_string(index=False))
    except Exception as error:
        print("Could not read CSV:", error)

print("\n========== INSPECTION COMPLETE ==========")
