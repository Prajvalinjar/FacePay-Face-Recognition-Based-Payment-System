
from pathlib import Path
import pandas as pd

ROOT = Path("ml_engine/dataset/SCUT_PV_v1")

TRAIN_CSV = ROOT / "CSV" / "SCUT_PV_V1_1100_train.csv"
TEST_CSV = ROOT / "CSV" / "SCUT_PV_V1_1100_pair_test.csv"

train = pd.read_csv(TRAIN_CSV, header=None)
test = pd.read_csv(TEST_CSV, header=None)

print("TRAIN CSV")
print("Rows:", len(train))
print(train.head())

print("\nTEST CSV")
print("Rows:", len(test))
print(test.head())

# Check expected original image paths
raw_dir = ROOT / "Sample" / "RAW"

print("\nChecking sample RAW folder:")
print("Exists:", raw_dir.exists())

if raw_dir.exists():
    images = list(raw_dir.rglob("*.jpg"))
    print("Available JPG images:", len(images))
    print("Example paths:")

    for image in images[:10]:
        print(image.relative_to(raw_dir))

print("\nDataset verification completed.")
