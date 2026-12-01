# Legacy PalmPass Tests Archive

These test files were archived from active FacePay pytest discovery (`pytest.ini -> norecursedirs = legacy_palmpass_archive`) after auditing every failure during final production-readiness verification. None of the failures represented a FacePay regression or weakened security control; each file asserted removed PalmPass-era domain contracts:

| Archived File | Legacy PalmPass Contract Asserted | Modern FacePay Replacement Coverage |
|---|---|---|
| `test_50_sample_enrollment.py` | Palm enrollment (`hand_designation="Right"`, 50 frames, synthetic skin blobs `NO_PALM_DETECTED`) and unverified `/enrollment/start` | `test_facepay_biometrics_and_payments.py`, `test_enrollment_mobile_fix.py`, `test_mobile_enrollment_fast_demo_workflow.py` |
| `test_api_flow.py` | Seeded `@palmpass.local` emails and implicit unregistered `DEV-101` auto-provisioning | `test_auth_roles_and_security.py`, `test_merchant_approvals.py` |
| `test_biometric_and_payments.py` | `mobilenet_v3_siamese_v1`, `INVALID_PALM_GEOMETRY`, `PALM_SIDE_NOT_VISIBLE`, dorsal/fingers-only synthetic images, unverified enrollment | `test_facepay_biometrics_and_payments.py`, `test_presentation_attack_and_spoof_detection.py`, `test_accuracy_regression_set.py` |
| `test_duplicate_audit_and_review.py` | `hand_designation="Right"` palm enrollment without KYC/OTP verification and single-step checkout | `test_cashfree_mobile_and_admin_review.py`, `test_presentation_attack_and_spoof_detection.py` |
| `test_multi_user_real_flow.py` | Synthetic skin-blob palm samples and unverified `/enrollment/start` | `test_facepay_biometrics_and_payments.py`, `test_demomart_pos_payment_security.py` |
| `test_palmpay_features_and_ledger.py` | `agent@palmpass.local` and `PP-AGT-4401` (`@facepay.local` / `FP-AGT-4401` now) | `test_financial_characterization.py`, `test_auth_roles_and_security.py` |
| `test_registration_enrollment_and_merchant_recognition.py` | `mobilenet_v3_siamese_v1`, `hand_designation="Right"`, `INVALID_PALM_GEOMETRY`, and unverified `/enrollment/start` | `test_facepay_biometrics_and_payments.py`, `test_accuracy_regression_set.py`, `test_mobile_self_enrollment_and_deployment.py` |
