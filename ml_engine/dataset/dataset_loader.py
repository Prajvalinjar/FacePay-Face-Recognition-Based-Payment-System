"""
PalmPass - Academic Dataset Loader & Integrity Audit
===================================================
Inspects, parses, and audits the available biometric dataset resources:
1. SCUT_PV_v1 RAW BMP sample images (5 samples for subject 1100).
2. SCUT_PV_v1 ROI JPG sample images across 6 scale folders (30 files).
   - Accurately distinguishes the 5 underlying physical captures from the 6 scale variants.
3. SCUT_PV_v1 protocol CSV files:
   - Training protocol (5,500 entries)
   - Pair testing protocol (49,500 pairs)
   - Explicitly audits and reports missing image references WITHOUT silent substitution.
4. Custom webcam captures from PalmPass_Custom (pilot and raw directories).
   - Maps captures to anonymous participant identifiers.
"""

import csv
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple


class PalmPassDatasetLoader:
    """Loads and audits SCUT_PV_v1 and PalmPass_Custom datasets."""

    def __init__(self, project_root: Optional[Path] = None):
        if project_root is None:
            # Anchor to PalmPass root (2 levels up from ml_engine/dataset)
            self.project_root = Path(__file__).resolve().parents[2]
        else:
            self.project_root = Path(project_root)

        self.scut_root = self.project_root / "ml_engine" / "dataset" / "SCUT_PV_v1"
        self.scut_sample_raw = self.scut_root / "Sample" / "RAW"
        self.scut_sample_roi = self.scut_root / "Sample" / "ROI"
        self.scut_csv_dir = self.scut_root / "CSV"

        self.custom_root = self.project_root / "ml_engine" / "dataset" / "PalmPass_Custom"
        self.custom_pilot = self.custom_root / "pilot"
        self.custom_raw = self.custom_root / "raw"
        self.custom_metadata = self.custom_root / "metadata" / "capture_metadata.csv"

        self.scales = ["scale1.0", "scale1.2", "scale1.4", "scale1.6", "scale1.8", "scale2.0"]

    def load_scut_raw_samples(self) -> List[Dict[str, Any]]:
        """
        Loads the 5 available uncompressed SCUT RAW BMP sample images.
        """
        samples = []
        if not self.scut_sample_raw.exists():
            return samples

        for file_path in sorted(self.scut_sample_raw.glob("*.bmp")):
            # Filename convention: {subject_id}_{capture_num}.bmp (e.g. 1100_1.bmp)
            stem = file_path.stem
            parts = stem.split("_")
            subject_id = parts[0] if len(parts) >= 1 else "unknown"
            capture_idx = parts[1] if len(parts) >= 2 else "1"

            samples.append({
                "subject_id": subject_id,
                "capture_idx": capture_idx,
                "filename": file_path.name,
                "path": str(file_path),
                "relative_path": file_path.relative_to(self.project_root).as_posix(),
                "file_type": "RAW_BMP",
                "is_synthetic": False,
            })
        return samples

    def load_scut_roi_samples(self) -> Dict[str, Any]:
        """
        Loads ROI images from the 6 scale folders.
        Carefully separates the physical captures from the 6 scale crops.
        """
        scale_records: Dict[str, List[Dict[str, Any]]] = {}
        unique_captures: Set[str] = set()

        for scale in self.scales:
            scale_dir = self.scut_sample_roi / scale
            scale_records[scale] = []
            if not scale_dir.exists():
                continue

            for file_path in sorted(scale_dir.glob("*.jpg")):
                stem = file_path.stem
                unique_captures.add(stem)
                scale_records[scale].append({
                    "scale": scale,
                    "filename": file_path.name,
                    "capture_id": stem,
                    "path": str(file_path),
                    "relative_path": file_path.relative_to(self.project_root).as_posix(),
                })

        total_files = sum(len(v) for v in scale_records.values())

        return {
            "total_roi_files": total_files,
            "unique_physical_captures_count": len(unique_captures),
            "unique_capture_ids": sorted(list(unique_captures)),
            "scales_available": [s for s, imgs in scale_records.items() if len(imgs) > 0],
            "by_scale": scale_records,
            "note": (
                "SCIENTIFIC NOTICE: The 30 ROI images are 6 scale variations "
                "of 5 physical captures (subject 1100, captures 1-5). "
                "They must NOT be treated as 30 independent identity samples."
            ),
        }

    def audit_train_csv(self) -> Dict[str, Any]:
        """
        Audits SCUT_PV_V1_1100_train.csv (5,500 expected entries).
        Checks which image files actually exist on disk.
        """
        csv_path = self.scut_csv_dir / "SCUT_PV_V1_1100_train.csv"
        if not csv_path.exists():
            return {"error": f"CSV not found: {csv_path}"}

        total_entries = 0
        resolved_entries = 0
        missing_entries = 0
        subject_counts: Dict[str, int] = {}
        sample_missing = []

        with open(csv_path, mode="r", encoding="utf-8") as f:
            reader = csv.reader(f)
            for row in reader:
                if not row or len(row) < 2:
                    continue
                total_entries += 1
                rel_img_path, label = row[0].strip(), row[1].strip()

                # Check if file exists in SCUT_PV_v1/Sample/ROI (checking scale1.0)
                # or raw
                path_scale1 = self.scut_sample_roi / "scale1.0" / Path(rel_img_path).name
                path_direct = self.scut_root / rel_img_path

                exists = path_scale1.exists() or path_direct.exists()
                if exists:
                    resolved_entries += 1
                else:
                    missing_entries += 1
                    if len(sample_missing) < 5:
                        sample_missing.append(rel_img_path)

                subj = rel_img_path.split("/")[0] if "/" in rel_img_path else "unknown"
                subject_counts[subj] = subject_counts.get(subj, 0) + 1

        return {
            "csv_filename": csv_path.name,
            "total_entries": total_entries,
            "resolved_entries": resolved_entries,
            "missing_entries": missing_entries,
            "available_coverage_pct": round((resolved_entries / total_entries * 100.0) if total_entries > 0 else 0.0, 2),
            "sample_missing_references": sample_missing,
            "audit_conclusion": (
                f"Full SCUT dataset is not present. Out of {total_entries} training entries, "
                f"{resolved_entries} match available sample files; {missing_entries} references "
                f"are missing in this academic sample slice. Missing images are NOT substituted."
            ),
        }

    def audit_pair_test_csv(self) -> Dict[str, Any]:
        """
        Audits SCUT_PV_V1_1100_pair_test.csv (49,500 expected pairs).
        Checks pairwise availability without silent substitution.
        """
        csv_path = self.scut_csv_dir / "SCUT_PV_V1_1100_pair_test.csv"
        if not csv_path.exists():
            return {"error": f"CSV not found: {csv_path}"}

        total_pairs = 0
        fully_resolved_pairs = 0
        missing_pairs = 0
        sample_missing = []

        with open(csv_path, mode="r", encoding="utf-8") as f:
            reader = csv.reader(f)
            for row in reader:
                if not row or len(row) < 3:
                    continue
                total_pairs += 1
                path1, path2, label = row[0].strip(), row[1].strip(), row[2].strip()

                p1_exists = (self.scut_sample_roi / "scale1.0" / Path(path1).name).exists()
                p2_exists = (self.scut_sample_roi / "scale1.0" / Path(path2).name).exists()

                if p1_exists and p2_exists:
                    fully_resolved_pairs += 1
                else:
                    missing_pairs += 1
                    if len(sample_missing) < 3:
                        sample_missing.append((path1, path2))

        return {
            "csv_filename": csv_path.name,
            "total_pairs": total_pairs,
            "fully_resolved_pairs": fully_resolved_pairs,
            "missing_pairs": missing_pairs,
            "available_coverage_pct": round((fully_resolved_pairs / total_pairs * 100.0) if total_pairs > 0 else 0.0, 4),
            "sample_missing_pairs": sample_missing,
            "audit_conclusion": (
                f"Out of {total_pairs} test pairs, {fully_resolved_pairs} pairs have both images "
                f"available in the sample set. {missing_pairs} pairs cannot be tested without "
                f"the complete SCUT dataset. No fake samples are generated."
            ),
        }

    def load_custom_captures(self) -> Dict[str, Any]:
        """
        Loads custom webcam captures from PalmPass_Custom, reading metadata
        and assigning anonymous participant IDs.
        """
        captures = []
        pilot_images = sorted(list(self.custom_pilot.glob("*.png")))
        raw_images = sorted(list(self.custom_raw.glob("*.png")))
        all_custom = pilot_images + raw_images

        # Read metadata CSV
        metadata_map: Dict[str, Dict[str, str]] = {}
        if self.custom_metadata.exists():
            try:
                with open(self.custom_metadata, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for r in reader:
                        fn = r.get("filename")
                        if fn:
                            metadata_map[fn] = r
            except Exception:
                pass

        for idx, img_path in enumerate(all_custom, start=1):
            meta = metadata_map.get(img_path.name, {})
            # Ensure anonymous participant ID
            anon_id = meta.get("test_id") or f"anon_pilot_{idx:03d}"

            captures.append({
                "anonymous_id": anon_id,
                "filename": img_path.name,
                "folder": img_path.parent.name,
                "file_path": str(img_path),
                "relative_path": img_path.relative_to(self.project_root).as_posix(),
                "timestamp": meta.get("timestamp", "N/A"),
                "scenario": meta.get("scenario", "Custom visible-light capture"),
                "brightness": meta.get("brightness", "N/A"),
                "contrast": meta.get("contrast", "N/A"),
                "blur_laplacian_var": meta.get("blur_laplacian_var", "N/A"),
                "quality_warning": meta.get("quality_warning", "None"),
            })

        return {
            "total_custom_captures": len(captures),
            "pilot_captures_count": len(pilot_images),
            "raw_captures_count": len(raw_images),
            "captures": captures,
            "metadata_csv_path": str(self.custom_metadata),
        }

    def generate_full_summary(self) -> Dict[str, Any]:
        """Aggregates an end-to-end dataset audit summary."""
        raw_samples = self.load_scut_raw_samples()
        roi_samples = self.load_scut_roi_samples()
        train_audit = self.audit_train_csv()
        pair_audit = self.audit_pair_test_csv()
        custom_data = self.load_custom_captures()

        return {
            "dataset_name": "PalmPass Multi-Source Dataset Audit",
            "scut_raw_bmp_samples_count": len(raw_samples),
            "scut_roi_jpg_samples_count": roi_samples["total_roi_files"],
            "scut_unique_physical_captures": roi_samples["unique_physical_captures_count"],
            "scut_scales_count": len(roi_samples["scales_available"]),
            "train_protocol": train_audit,
            "pair_test_protocol": pair_audit,
            "custom_webcam_captures": custom_data,
            "scientific_disclaimer": (
                "Ordinary USB webcam visible-light captures must not be conflated with NIR palm vein "
                "biometrics. SCUT_PV_v1 samples are NIR, while PalmPass_Custom webcam images are visible-light."
            ),
        }


def main():
    loader = PalmPassDatasetLoader()
    summary = loader.generate_full_summary()

    print("=" * 70)
    print("  PalmPass - Dataset Management & Protocol Audit Report")
    print("=" * 70)
    print(f"  SCUT RAW BMP Samples        : {summary['scut_raw_bmp_samples_count']} (Subject 1100)")
    print(f"  SCUT ROI Samples Total      : {summary['scut_roi_jpg_samples_count']} across {summary['scut_scales_count']} scales")
    print(f"  SCUT Unique Physical Captures: {summary['scut_unique_physical_captures']} (5 captures x 6 scale crops)")
    print("-" * 70)
    print(f"  Train Protocol CSV Entries   : {summary['train_protocol']['total_entries']}")
    print(f"  - Resolved on disk           : {summary['train_protocol']['resolved_entries']}")
    print(f"  - Missing references         : {summary['train_protocol']['missing_entries']}")
    print("-" * 70)
    print(f"  Pair Test CSV Pairs          : {summary['pair_test_protocol']['total_pairs']}")
    print(f"  - Fully Resolved Pairs       : {summary['pair_test_protocol']['fully_resolved_pairs']}")
    print(f"  - Missing Pairs              : {summary['pair_test_protocol']['missing_pairs']}")
    print("-" * 70)
    print(f"  Custom Webcam Captures       : {summary['custom_webcam_captures']['total_custom_captures']}")
    print(f"  Metadata Log                 : {summary['custom_webcam_captures']['metadata_csv_path']}")
    print("=" * 70)
    print(f"\n[SCIENTIFIC NOTICE]\n{summary['scientific_disclaimer']}\n")


if __name__ == "__main__":
    main()
