import sys
import os
sys.path.insert(0, os.getcwd())

import time
import base64
import cv2
import numpy as np
from sqlalchemy import select
from backend.app.ml.adapter import ml_adapter
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import User, BiometricTemplate
import asyncio

async def profile_backend_stages():
    img_t1 = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert img_t1 is not None
    _, buf = cv2.imencode(".jpg", img_t1, [cv2.IMWRITE_JPEG_QUALITY, 85])
    b64_str = base64.b64encode(buf.tobytes()).decode("utf-8")
    payload_size_kb = len(b64_str) / 1024.0

    print("=" * 60)
    print(f"PIPELINE PROFILING - Image shape: {img_t1.shape}, Base64 size: {payload_size_kb:.1f} KB")
    print("=" * 60)

    # 1. DB Query & Decryption profiling
    async with AsyncSessionLocal() as db:
        t0 = time.perf_counter()
        stmt = (
            select(BiometricTemplate, User)
            .join(User, BiometricTemplate.user_id == User.id)
            .where(BiometricTemplate.status.in_(["Active", "ReviewRequired"]), User.status == "active")
        )
        res = await db.execute(stmt)
        rows = res.all()
        t_db = (time.perf_counter() - t0) * 1000

        t0 = time.perf_counter()
        enrolled_data = []
        for tmpl, u in rows:
            vec = ml_adapter.decrypt_template_to_vector(tmpl.template_data)
            enrolled_data.append({
                "template_id": tmpl.id,
                "user_id": tmpl.user_id,
                "username": u.name,
                "vector": vec,
                "template_status": tmpl.status,
            })
        t_decrypt = (time.perf_counter() - t0) * 1000

    print(f"DB Query time: {t_db:.2f} ms ({len(rows)} templates)")
    print(f"Decryption time: {t_decrypt:.2f} ms")

    # 2. Detailed ML stage timings across 10 warm runs
    runs = 10
    timings = {
        "b64_decode": [],
        "face_detection": [],
        "face_validation": [],
        "face_alignment": [],
        "liveness_pad": [],
        "arcface_embedding": [],
        "template_matching": [],
        "total_identify": [],
    }

    for i in range(runs):
        t_start = time.perf_counter()

        # Step A: B64 decode
        t0 = time.perf_counter()
        img = ml_adapter.decode_base64_image(b64_str)
        t_decode = (time.perf_counter() - t0) * 1000
        timings["b64_decode"].append(t_decode)

        # Step B: Face Detection
        t0 = time.perf_counter()
        detection = ml_adapter.detector.detect(img)
        t_det = (time.perf_counter() - t0) * 1000
        timings["face_detection"].append(t_det)

        # Step C: Validation
        t0 = time.perf_counter()
        is_valid, val_status, metrics = ml_adapter.validator.validate(img, detection)
        t_val = (time.perf_counter() - t0) * 1000
        timings["face_validation"].append(t_val)

        # Step D: Alignment
        face = detection.faces[0]
        t0 = time.perf_counter()
        aligned = ml_adapter.aligner.align(img, face)
        t_align = (time.perf_counter() - t0) * 1000
        timings["face_alignment"].append(t_align)

        # Step E: Liveness / PAD
        t0 = time.perf_counter()
        liveness_res = ml_adapter.pad.evaluate(aligned, img, face_box=face.box)
        t_pad = (time.perf_counter() - t0) * 1000
        timings["liveness_pad"].append(t_pad)

        # Step F: ArcFace embedding
        t0 = time.perf_counter()
        emb = ml_adapter.recognizer.extract_feature(aligned)
        t_emb = (time.perf_counter() - t0) * 1000
        timings["arcface_embedding"].append(t_emb)

        # Step G: 1:N matching
        t0 = time.perf_counter()
        match_res = ml_adapter.matcher.match(emb, enrolled_data)
        t_match = (time.perf_counter() - t0) * 1000
        timings["template_matching"].append(t_match)

        t_total = (time.perf_counter() - t_start) * 1000
        timings["total_identify"].append(t_total)

    print("\nSTAGE LATENCY (10 warm runs):")
    print(f"{'Stage':<25} {'Cold (Run 1)':<15} {'p50':<12} {'p95':<12}")
    print("-" * 65)
    for k, v in timings.items():
        cold = v[0]
        p50 = float(np.percentile(v[1:], 50)) if len(v) > 1 else v[0]
        p95 = float(np.percentile(v[1:], 95)) if len(v) > 1 else v[0]
        print(f"{k:<25} {cold:<15.2f} {p50:<12.2f} {p95:<12.2f}")

if __name__ == "__main__":
    asyncio.run(profile_backend_stages())
