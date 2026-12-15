# Security Tests & Baseline Artifacts

Security controls, test suites, and scan configs for NFR-03, NFR-04, NFR-05, NFR-06, and NFR-08.

## Test Files (for Test Spec / Verification)

| Requirement | What it covers | Files |
|---|---|---|
| **NFR-03** Authorization | Write-route inventory and guest/member/author/admin/community/issue permission boundaries | `backend/tests/core/test_authorization_matrix.py` |
| **NFR-04** XSS & Markdown safety | Shared payloads rendered safely without script execution or disallowed URI schemes | `tests/security/xss_payloads.txt`, `backend/tests/core/test_markdown.py`, `backend/tests/core/test_sanitize.py`, `frontend/src/components/ui/MarkdownContent.test.tsx` |
| **NFR-05** Upload abuse & expiring media links | Content sniffing (no filename/`Content-Type` trust), executable/disallowed-type rejection, EXIF stripping, pixel/byte caps, and MinIO presigned URL expiry (`403`) | `backend/tests/core/test_upload_abuse.py`, `backend/tests/modules/account/test_profiles.py` (#74), `backend/tests/modules/post/test_media.py` (#76), `backend/tests/modules/post/test_storage_integration.py` (#76), `frontend/src/features/feed/utils/mediaRules.test.ts` |
| **NFR-06** Secret hygiene & scan | Production placeholder guards, key masking in config/logs, and full-history secret scan (`gitleaks`) with documented allow-list | `.gitleaks.toml`, `.github/workflows/ci.yml` (`secret-scan`), `backend/tests/core/test_config_and_core.py` |
| **NFR-08** Vulnerability & baseline scan | Dependency audits (`pip-audit`, `npm audit`) and OWASP ZAP baseline scan (`make security-scan`) with rule suppressions | `Makefile` (`security-scan`), `tests/security/zap-rules.tsv`, `.github/workflows/ci.yml` (`backend-audit`, `frontend`, `security-scan`) |

## NFR-05 Upload Abuse Coverage Breakdown

### Covered by #74 (`backend/tests/modules/account/test_profiles.py`)
- JPEG/PNG/WebP magic-byte detection ignoring spoofed `Content-Type` (`application/octet-stream`, `text/plain`) and server-generated WebP normalization keys.
- EXIF orientation fix and GPS/camera EXIF stripping on upload.
- Corrupt/truncated files with valid leading magic bytes and Pillow decompression bombs (`MAX_IMAGE_PIXELS`).
- Disallowed avatar payloads (`text`, `GIF`, `MP4`, empty body) sent with `.png`/`image/png`.
- Avatar size cap (`AVATAR_MAX_BYTES`) rejection and early streaming abort without full read.
- Live MinIO round-trip put/replace/delete cleanup.

### Covered by #76 (`backend/tests/modules/post/test_media.py` & `test_storage_integration.py`)
- Server-side storage key generation (user filename excluded from key, `object_key` omitted from API response).
- Service-level `upload_media` rejection of plain text and GIF files and oversized images (`MEDIA_IMAGE_MAX_BYTES`).
- WebP sniffing, owner-only delete (`403`), attached media conflict (`409`), and missing media (`404`).
- Direct MinIO presigned GET round-trip, post-delete `403/404`, and direct `storage.presigned_get_url` 1 s TTL expiration (`test_presigned_url_expires`).

### Added in WBS-12.3a (`backend/tests/core/test_upload_abuse.py`)
- Executable binaries (ELF, PE/MZ, shell script) renamed to `.png` rejected with `422` on both `POST /api/v1/media` and `PUT /api/v1/users/me/avatar`.
- Valid extensions (`.png`, `.webp`, `.jpg`, `.mp4`) paired with HTML, SVG, PDF, ZIP, GIF payloads rejected with `422`; `MP4` disguised as `avatar.png` rejected on avatar upload; path-traversal filenames (`../../etc/passwd.png`) and wrong `Content-Type` headers on valid PNG bytes stored only under canonical `image/png` UUID keys.
- Oversized image (`MEDIA_IMAGE_MAX_BYTES`), oversized video (`MEDIA_VIDEO_MAX_BYTES`), and oversized avatar (`AVATAR_MAX_BYTES`) rejected with `422` over HTTP, plus early streaming abort for oversized video.
- Short-TTL `X-Amz-Expires` verification and live MinIO end-to-end expiry (`200` before 1 s TTL -> `403` after expiry) for URLs returned by `POST /api/v1/media` and `PUT /api/v1/users/me/avatar`.

## XSS Fixtures (`xss_payloads.txt`)

Read `xss_payloads.txt` as UTF-8, one input per line. WBS-5.5b checks that posts and comments display these strings as React text. WBS-6.2 and WBS-7.2 use the same inputs for article and issue previews and published views, checking that raw HTML is skipped and that links and images accept only the documented schemes. The API round-trip tests compare the original strings before rendering.
