# ConveyorIQ Changelog

All notable releases and engineering platform updates are documented here.

## [0.3.2] - 2026-12-24

### Fixed
- **Mobile Server Unreachable & Reconnect Resilience**:
  - Added `AbortController` timeouts (`12s` API / `5s` health) and automatic exponential-backoff retries on idempotent requests (`GET`/`HEAD`) in `apiClient.ts` to absorb brief Wi-Fi wakeups and mobile network transitions.
  - Stopped `App.tsx` and `tryRefreshAccessToken()` from clearing saved sessions on transient network errors (`status === 0`); sessions are now cleared only on explicit `401`/`403` rejections from the server, with cached user metadata keeping the app usable while reconnecting.
  - Added automatic `5s` reconnect polling plus `online` and `visibilitychange` listeners in `DesktopShell.tsx`, paired with a live offline/reconnecting banner and **Retry Now** action.
  - Kept the Login screen clean by default (no server URL/port box), and added **Retry Connection** plus an expandable **Change server address** recovery panel strictly when a connection error occurs.
  - Added `infrastructure/docker/start-server.ps1` to start Docker Desktop (when stopped), launch PostgreSQL/Redis/FastAPI containers, and verify `http://<LAN-IP>:8000/api/v1/health`.

---

## [0.3.1] - 2026-12-24

### Security
- **Hardened Release-Signed Android APK & Play Protect Compliance**:
  - Removed `REQUEST_INSTALL_PACKAGES` permission (the primary Play Protect "harmful app / dropper" heuristic trigger); in-app updates now safely open verified same-origin download URLs in the device browser with SHA-256 display.
  - Switched Android packaging from debug-signed (`debuggable=true`) to private RSA-2048 **release-signed** builds (`assembleRelease`, `debuggable=false`, keystore stored outside git in `%USERPROFILE%\.conveyoriq-keys\`).
  - Set `android:allowBackup="false"`, `android:fullBackupContent="false"`, and disabled global cleartext HTTP (`usesCleartextTraffic="false"`), restricting plain HTTP strictly to local private LAN endpoints via `network_security_config.xml`.
  - Hardened Android `WebView` (`setWebContentsDebuggingEnabled(false)`, disabled file/content/universal file URL access, `MIXED_CONTENT_NEVER_ALLOW`, disabled geolocation and saved form/password autofill).
  - Added `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and conditional `Strict-Transport-Security` headers on FastAPI responses, plus strict same-origin `/api/v1/updates/` checks in the updater client.

---

## [0.3.0] - 2026-12-24

### Added
- **In-App Updates for Mobile APK & Desktop**:
  - Central server release endpoints (`GET /api/v1/updates/latest`, `GET /api/v1/updates/android/download`, `GET /api/v1/updates/windows/download`) reading `installers/output/latest.json` with SHA-256 verification headers.
  - Native Android Capacitor plugin (`AppUpdaterPlugin.java`) that reads installed `PackageInfo.versionName`, downloads the updated APK with live progress events, verifies SHA-256 checksum, requests install permission if needed, and launches the native Android package installer via `FileProvider`.
  - Floating in-app `UpdateNotifier` banner (with expandable What's New notes, live progress bar, **Update Now**, and **Later**) plus manual **Check for Updates** card in **Settings**.
  - `mobile/build-apk.ps1` now automatically generates `installers/output/latest.json` with SHA-256 checksums for mobile and Windows artifacts.

---

## [0.2.0] - 2026-12-23

### Added
- **Android Mobile APK (`@conveyoriq/mobile`)**:
  - Capacitor Android build pipeline (`mobile/build-apk.ps1`) with automatic PC LAN IP discovery, cleartext LAN HTTP permissions, Android 15 safe-area insets (`MainActivity` + `values-v35/styles.xml`), and login **Test** / **Use PC LAN IP** controls.
  - Responsive mobile UX with bottom 5-tab quick navigation, edge-swipe drawer gestures, swipe-to-dismiss drawer, pull-down-to-refresh gesture, and mobile card views on Dashboard & User Management.
  - Custom ConveyorIQ precision bevelled emblem icon, Android adaptive launcher icon, and executive launch animation (`LaunchSplash` + `ConveyorLogo`).
  - Cleaned up Login screen (removed exposed server URL/port fields from sign-in) and removed AI model name clutter from the AI Design Assistant header.
  - Added full-screen maximize toggle (`Fullscreen` / `Exit Fullscreen` / `Esc`) in **CAD Design Studio** across the 3D Assembly viewport and all 2D orthographic drawings (`Top`, `Front`, `Side`, `General Arrangement`).
- **Central PostgreSQL Workspace Persistence (Migration `0006_settings_and_drafts`)**:
  - Persisted general software settings (`app_settings` table) and saved enquiry/project drafts (`workspace_drafts` table) in PostgreSQL across desktop and mobile clients (`GET/PATCH /api/v1/settings`, `GET/PUT/DELETE /api/v1/drafts`).
- **Security Hardening**:
  - Redis + in-memory login brute-force rate limiter (`429` + `Retry-After` + `auth.rate_limited` audit events).
  - Password complexity enforcement (`>= 8` chars, uppercase, lowercase, digit) across account creation, password reset, and self-service `POST /api/v1/auth/change-password`.
  - Token version (`ver`) revocation checks across REST API, refresh tokens, and WebSocket `/ws`.
  - HTTP security headers middleware (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cache-Control: no-store` on sensitive endpoints).
  - Hardened Electron `will-attach-webview`, runtime permission denial, packaged navigation lock, and `http:`/`https:` URL validation.

### Fixed
- **User Management (`UsersPage`, `apiClient`, `backend/api/users.py`)**:
  - Properly formatted FastAPI `422` validation error arrays so errors display clearly instead of `[object Object]`.
  - Surfaced field-level validation messages for Full Name, Email, and Password, replaced `.local` placeholder with valid `jane@conveyoriq.com`, and prevented self-role downgrade or unnecessary JWT invalidation when editing own specialization.
  - Added inline Active/Disabled toggle, optional password reset, and in-app delete confirmation.

### Verified Artifacts
- Windows Desktop Installer: `installers/output/ConveyorIQ Setup 0.2.0.exe`
- Android Mobile APK: `installers/output/ConveyorIQ-mobile-0.2.0.apk`

---

## [0.1.0] - 2026-12-17

### Added
- Initial Windows Electron desktop application + central FastAPI/PostgreSQL/Redis backend.
- Full workflow across Customers, Enquiries, Projects, AI Design Assistant (`qwen3.5:2b`), Engineering Calculator, CAD Design Studio (FreeCAD STEP + DXF/STL/PDF), Component Catalogue, BOM, Inventory, Suppliers, Costing (with Material master & Profit/Loss reporting), Quotations, Approvals, Production, Reports, and Role Specializations.
