"""Regression tests for FacePay cached multi-embedding matching and template loading."""
import uuid
import cv2
import numpy as np
import pytest
from sqlalchemy import delete

from ml_engine.face.face_matcher import FaceMatcher, build_vectorized_face_index
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models.user import User
from backend.app.db.models.biometric import BiometricTemplate
from backend.app.ml.adapter import ml_adapter


def template(uid, vector):
    return {
        "user_id": uid,
        "username": uid,
        "template_id": "T-" + uid,
        "template_status": "Active",
        "vector": np.asarray(vector, dtype=np.float32),
    }


def test_multi_embedding_cache_has_one_metadata_record_per_row():
    templates = [
        template("U1", [[2.0, 0, 0], [0.9, 0.3, 0]]),
        template("U2", [0, 1, 0]),
    ]
    matrix, meta = build_vectorized_face_index(templates)
    assert matrix.shape == (3, 3)
    assert len(meta) == 3
    assert [m["user_id"] for m in meta] == ["U1", "U1", "U2"]
    np.testing.assert_allclose(np.linalg.norm(matrix, axis=1), [1, 1, 1], atol=1e-6)
    matched = FaceMatcher().match(
        np.array([1.0, 0, 0], dtype=np.float32),
        templates,
        enrolled_matrix=matrix,
        enrolled_meta=meta,
    )
    assert matched["matched"] is True
    assert matched["matched_user_id"] == "U1"
    # Separation must measure distance to U2 (0.0), not U1's second row (0.9487)
    assert matched["candidate_separation"] == 1.0


def test_multi_embedding_ambiguity_checks_nearest_distinct_user():
    templates = [
        template("U1", [[1.0, 0, 0], [0.99, 0.1, 0]]),
        template("U2", [0.985, 0.17, 0]),
    ]
    matrix, meta = build_vectorized_face_index(templates)
    res = FaceMatcher(default_threshold=0.38, candidate_margin=0.04).match(
        np.array([1.0, 0, 0], dtype=np.float32),
        templates,
        enrolled_matrix=matrix,
        enrolled_meta=meta,
    )
    assert res["matched"] is False
    assert res["status"] == "AMBIGUOUS_MATCH"


def test_misaligned_old_cache_uses_supplied_templates_to_match():
    templates = [template("U1", [[1, 0, 0], [0.9, 0.1, 0]])]
    old_matrix = np.array([[1, 0, 0], [0.9, 0.1, 0]], dtype=np.float32)
    old_meta = [{"user_id": "U1", "username": "U1"}]
    matched = FaceMatcher().match(
        np.array([1.0, 0, 0], dtype=np.float32),
        templates,
        enrolled_matrix=old_matrix,
        enrolled_meta=old_meta,
    )
    assert matched["matched"] is True
    assert matched["matched_user_id"] == "U1"


def test_invalid_references_are_skipped_without_crashing():
    templates = [
        template("BAD", [[0, 0, 0], [float("nan"), 0, 0]]),
        template("OK", [1, 0, 0]),
    ]
    matrix, meta = build_vectorized_face_index(templates)
    assert matrix.shape == (1, 3)
    assert len(meta) == 1 and meta[0]["user_id"] == "OK"


def test_distinct_people_do_not_match_if_below_threshold():
    templates = [template("U1", [[1, 0, 0], [0.8, 0.6, 0]])]
    matrix, meta = build_vectorized_face_index(templates)
    result = FaceMatcher().match(
        np.array([0, 0, 1], dtype=np.float32),
        templates,
        enrolled_matrix=matrix,
        enrolled_meta=meta,
    )
    assert result["matched"] is False
    assert result["status"] == "UNKNOWN_USER"


@pytest.mark.anyio
async def test_cached_db_multi_embedding_template_matches_and_skips_corrupt_row():
    img = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert img is not None
    emb, status_code, _ = ml_adapter.extract_embedding_detailed(img)
    assert emb is not None and status_code == "SUCCESS"

    rng = np.random.default_rng(42)
    emb_var = emb * 0.995 + rng.normal(0, 0.004, emb.shape).astype(np.float32)
    enc_b64, _ = ml_adapter.create_enrolled_template([emb, emb_var, emb])

    uid_ok = f"USR-CACHE-{uuid.uuid4().hex[:8]}"
    uid_bad = f"USR-BADTMPL-{uuid.uuid4().hex[:8]}"
    tid_ok = f"TMPL-CACHE-{uuid.uuid4().hex[:8]}"
    tid_bad = f"TMPL-BAD-{uuid.uuid4().hex[:8]}"

    try:
        async with AsyncSessionLocal() as db:
            db.add_all([
                User(
                    id=uid_ok,
                    name="Cache Verified User",
                    email=f"{uid_ok.lower()}@facepay.test",
                    phone="+919900001111",
                    password_hash="not-used",
                    role="user",
                    status="active",
                    workspace="Customer Workspace",
                    payment_eligible=True,
                ),
                User(
                    id=uid_bad,
                    name="Corrupt Template User",
                    email=f"{uid_bad.lower()}@facepay.test",
                    phone="+919900001112",
                    password_hash="not-used",
                    role="user",
                    status="active",
                    workspace="Customer Workspace",
                    payment_eligible=False,
                ),
                BiometricTemplate(
                    id=tid_ok,
                    user_id=uid_ok,
                    template_data=enc_b64,
                    status="Active",
                    model_version=ml_adapter.model_version,
                    preprocessing_version=ml_adapter.preprocessing_version,
                ),
                BiometricTemplate(
                    id=tid_bad,
                    user_id=uid_bad,
                    template_data="enc-malformed-legacy-row",
                    status="ReviewRequired",
                    model_version=ml_adapter.model_version,
                    preprocessing_version=ml_adapter.preprocessing_version,
                ),
            ])
            await db.commit()

            ml_adapter.invalidate_template_cache()
            enrolled_data, enrolled_matrix, enrolled_meta = await ml_adapter.get_enrolled_templates_cached(
                db, force_refresh=True
            )

        assert enrolled_matrix is not None
        assert enrolled_matrix.shape[0] == len(enrolled_meta)
        user_rows = [m for m in enrolled_meta if m["user_id"] == uid_ok]
        assert len(user_rows) >= 2

        outcome = ml_adapter.identify(
            query_image=img,
            enrolled_templates=enrolled_data,
            threshold=0.38,
            enrolled_matrix=enrolled_matrix,
            enrolled_meta=enrolled_meta,
        )
        assert outcome["matched"] is True
        assert outcome["status"] == "MATCHED"
        assert outcome["matched_user_id"] == uid_ok
        assert outcome["similarity_score"] >= 0.90

        # Verify DB freshness signature refreshes warm cache automatically when a new template row appears
        # without needing force_refresh=True or waiting for the 60s TTL.
        uid_new = f"USR-FRESH-{uuid.uuid4().hex[:8]}"
        tid_new = f"TMPL-FRESH-{uuid.uuid4().hex[:8]}"
        try:
            async with AsyncSessionLocal() as db:
                db.add(User(
                    id=uid_new,
                    name="Freshly Enrolled User",
                    email=f"{uid_new.lower()}@facepay.test",
                    phone="+919900001113",
                    password_hash="not-used",
                    role="user",
                    status="active",
                    workspace="Customer Workspace",
                    payment_eligible=True,
                ))
                db.add(BiometricTemplate(
                    id=tid_new,
                    user_id=uid_new,
                    template_data=enc_b64,
                    status="Active",
                    model_version=ml_adapter.model_version,
                    preprocessing_version=ml_adapter.preprocessing_version,
                ))
                await db.commit()
                _, _, refreshed_meta = await ml_adapter.get_enrolled_templates_cached(db, force_refresh=False)
                assert any(m["user_id"] == uid_new for m in refreshed_meta)
        finally:
            async with AsyncSessionLocal() as db:
                await db.execute(delete(BiometricTemplate).where(BiometricTemplate.id == tid_new))
                await db.execute(delete(User).where(User.id == uid_new))
                await db.commit()
    finally:
        ml_adapter.invalidate_template_cache()
        async with AsyncSessionLocal() as db:
            await db.execute(delete(BiometricTemplate).where(BiometricTemplate.id.in_([tid_ok, tid_bad])))
            await db.execute(delete(User).where(User.id.in_([uid_ok, uid_bad])))
            await db.commit()
