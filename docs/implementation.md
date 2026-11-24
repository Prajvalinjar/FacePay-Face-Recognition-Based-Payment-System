# Implementation plan and requirements mapping

The 36-page October 2026 PalmPass SRS and the supplied brief form the baseline. Separate approved screen designs, a scanner SDK and a FastAPI OpenAPI document were unavailable. Route names, visual tokens and REST payloads below are provisional. Reconcile this matrix with the approved files before sign-off.

| Stage | Deliverable                                                                                          | Verification                                                    |
| ----- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1     | Next App Router, strict TypeScript, pinned dependencies                                              | Install, type generation, build                                 |
| 2     | Design tokens, reusable controls, themes and responsive console shell                                | Component and browser checks                                    |
| 3     | Register, sign in/out, reset, expiry, unauthorized page and role guards                              | Authentication and direct-route tests                           |
| 4     | User dashboard, consent, preview, review, capture submission and enrollment status                   | Enrollment progression and permission errors                    |
| 5     | Store overview, scanner selection, identification and scoped history                                 | Matched, unknown, timeout and network cases                     |
| 6     | Admin overview, users, stores, owners, devices, enrollments, identification and audit logs, settings | Search, filtering, sorting, pagination and management mutations |
| 7     | Server-only mock persistence, same-origin API gateway and proposed FastAPI contract                  | API integration and role isolation                              |
| 8     | Responsive navigation, tables, forms and charts                                                      | Desktop and mobile browser runs                                 |
| 9     | Accessible inputs, focus feedback, error announcements and automated coverage                        | Lint, component, API and browser suites                         |
| 10    | Production build and source distribution                                                             | Clean build, production-server tests and archive check          |

Public overview reads synthetic fixtures. Private routes require a server-validated session. Registration creates a user. Mock accounts and reset delivery are explicitly development features. Enrollment and identification are separate operations. The camera measures basic frame properties for operator feedback. Only the backend may accept a capture or return an identity.

## SRS traceability

| SRS functional group  | Implementation boundary                                                                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1–6, UC-01/04      | User registration, unique ID, profile edit, duplicate prevention, admin account lifecycle                                                                                        |
| FR-7–12, 86–90, UC-09 | Server session cookie, login/logout, expiry detection, role checks on pages and API                                                                                              |
| FR-13–20, UC-02       | Consent, backend-defined sample count, capture/review each sample, processing and terminal status                                                                                |
| FR-21–32              | Device selection, positioning guide, frame exposure/contrast/resolution, retake. Trusted service and actual NIR hardware must verify palm visibility, blur and vein suitability. |
| FR-33–48              | ROI extraction, denoising, vein enhancement and feature extraction belong to FastAPI. UI displays service status.                                                                |
| FR-49–59, UC-03       | Store capture; backend-supplied matched, unknown and rejected outcomes; no similarity calculation in the browser                                                                 |
| FR-60–65, UC-06       | Template metadata, version, activation and deactivation; actual protected templates stay on the backend                                                                          |
| FR-66–71, UC-05       | Register owner pending approval, approve or suspend, associate stores, owner-scoped store updates                                                                                |
| FR-72–78, UC-07       | Timestamped, store- and device-scoped identification logs; unknown results carry no user identity                                                                                |
| FR-79–85, UC-04/05/08 | Administrative record editing, status management, device inventory, settings and audit history                                                                                   |

Use substantive Chapter 3 requirements and Chapter 10 acceptance criteria where recovered captions or TOC entries refer to exam papers. Use PalmPass as requested; the SRS body also uses PalmPay. Payment features are outside scope. Acceptance criteria 3, 5–9 and 14 require hardware, a trusted model and experimental evidence for biometric sign-off. Synthetic outcomes demonstrate UI behavior only.

## Validation record

The standard Next.js production build completed with strict TypeScript checking. ESLint passed. The component and REST integration suite passed 13 tests. The nine Playwright scenarios passed at both desktop and mobile viewport sizes (18 runs), including automated accessibility checks on the overview and sign-in screens. The camera lifecycle scenario uses a generated video stream to verify capture, review, and track release. These are Chromium results; physical NIR devices and the project's real FastAPI service were unavailable.
