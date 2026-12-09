# Staff dashboard ↔ Worker API

**Worker:** `https://fedok144-api.lawrenceebialex.workers.dev`  
**Pages origin:** `https://fedokhotel.pages.dev` (CORS allow-list)

## Config

```html
<script>
window.FEDOK_STAFF_CONFIG = {
  apiBase: "https://fedok144-api.lawrenceebialex.workers.dev"
};
</script>
<script src="staff.js"></script>
```

Serve desk from the Pages origin so cookie sessions and CORS work.

## Auth

| Method | Path | Notes |
|--------|------|-------|
| POST | `/api/auth/login` | Body `{ username, password }`. Response includes `staff`, `expires_at`, `csrf_token`. Sets session + `fedok_csrf` cookies. |
| GET | `/api/auth/me` | Session restore; `{ staff }`. |
| POST | `/api/auth/logout` | Requires cookie session + `X-CSRF-Token` matching `fedok_csrf`. |

Invalid credentials: **401** `invalid_credentials` (not 500 after migration 002 + rate-limit fail-open).

## Reception data

| Method | Path | Permission |
|--------|------|------------|
| GET | `/api/config/rooms` | `config:read` (manager, receptionist) |
| GET | `/api/reservations` | `reservations:read` — filters: `status`, `from`/`to` (check_in_date), `reference` |
| GET | `/api/reports/dashboard` | `reports:read` (**manager only**) |

Receptionist stats are built from rooms + reservations. Managers use the dashboard report when permitted.

## Search limits

Backend list supports **booking reference** (and status/date). Guest name and phone search are **not** implemented on the API; the desk shows an honest message for those modes.

## CSRF

Mutations with a cookie session require header `X-CSRF-Token` equal to the `fedok_csrf` cookie value, and an allowed Origin.
