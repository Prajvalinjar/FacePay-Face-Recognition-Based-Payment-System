
from pathlib import Path

ROOT = Path("ml_engine/dataset/SCUT_PV_v1")

extensions = {
    ".jpg", ".jpeg", ".png", ".bmp",
    ".tif", ".tiff"
}

print("\n========== DATASET DIRECTORY CHECK ==========")

for folder in [ROOT, ROOT / "Sample", ROOT / "Sample" / "RAW",
               ROOT / "Sample" / "ROI"]:

    print(f"\nFolder: {folder}")
    print("Exists:", folder.exists())

    if folder.exists():
        files = [
            p for p in folder.rglob("*")
            if p.is_file()
        ]

        print("Total files:", len(files))

        for file in files[:15]:
            print(" ", file.relative_to(ROOT))

print("\n========== IMAGE EXTENSION COUNTS ==========")

all_files = [
    p for p in ROOT.rglob("*")
    if p.is_file()
]

for ext in sorted(extensions):
    matches = [
        p for p in all_files
        if p.suffix.lower() == ext
    ]
    print(f"{ext}: {len(matches)}")

print("\n========== SEARCH FOR CSV EXAMPLE ==========")

target = "955_1.jpg"

matches = [
    p for p in all_files
    if p.name.lower() == target.lower()
]

if matches:
    for match in matches:
        print("FOUND:", match)
else:
    print("NOT FOUND:", target)

print("\nDirectory inspection completed.")
