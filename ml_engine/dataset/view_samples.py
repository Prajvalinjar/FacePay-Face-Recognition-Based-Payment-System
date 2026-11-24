
from pathlib import Path
import cv2

ROOT = Path("ml_engine/dataset/SCUT_PV_v1")

folders = [
    ROOT / "Sample" / "RAW",
    ROOT / "Sample" / "ROI"
]

for folder in folders:
    print("\nInspecting:", folder)

    if not folder.exists():
        print("Folder not found.")
        continue

    images = [
        p for p in folder.iterdir()
        if p.suffix.lower() in
        {".png", ".jpg", ".jpeg", ".bmp", ".tif"}
    ]

    for path in images[:5]:
        image = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)

        if image is None:
            continue

        print(path.name, image.shape)

        display = image.copy()

        if len(display.shape) == 2:
            display = cv2.cvtColor(
                display, cv2.COLOR_GRAY2BGR
            )

        display = cv2.resize(display, (640, 480))
        cv2.imshow(folder.name + " - " + path.name, display)
        cv2.waitKey(0)
        cv2.destroyAllWindows()
