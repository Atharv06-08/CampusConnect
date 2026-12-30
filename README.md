# CampusConnect

CampusConnect is a React and Flask campus events app backed by Supabase. It supports a no-auth student or organizer switch, live event capacity, registrations, and organizer event management.

## Project folders

- frontend/ is a React app built with Vite.
- backend/ is the Flask API and Supabase client.
- backend/migrations/001_atomic_event_registration.sql adds row-locked registration, cancellation, event capacity updates, and event deletion RPCs.

## Local setup

Set the two Supabase values in backend/.env. The local file is ignored by Git. Install backend dependencies and start Flask:

    cd backend
    python -m venv venv
    .\venv\Scripts\Activate.ps1
    pip install -r requirements.txt
    python app.py

In a second terminal, install and start the frontend:

    cd frontend
    npm ci
    npm run dev

The frontend defaults to http://127.0.0.1:5000. Set VITE_API_URL in frontend/.env if the API runs elsewhere.

## Database migration

Apply backend/migrations/001_atomic_event_registration.sql to the existing Supabase project before using registration, cancellation, event edit, or event deletion. It creates a unique user/event index and security-invoker RPC functions that lock the event row while checking or changing seats. The migration does not alter existing row-level security policies.

The database role used by the publishable key must already have the table privileges and RLS policies needed by the current backend. If duplicate registrations already exist, the migration stops before creating the unique index so existing records are not deleted automatically.

## API routes

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /api/users | List user IDs, emails, and roles for the no-auth switcher |
| GET | /api/events | List campus events with applicant counts and available seats |
| GET | /api/events?organizer_id=uuid | Filter events by organizer |
| GET | /api/events/id | Read event details |
| POST | /api/events | Create an event |
| PATCH | /api/events/id | Edit an event or close/reopen registration |
| DELETE | /api/events/id | Delete an event and its registrations |
| POST | /api/registrations | Register a student, returning 409 for duplicate, closed, or full events |
| DELETE | /api/registrations | Deregister using user_id and event_id |
| GET | /api/me/registrations?user_id=uuid | List registrations for a selected student |
| GET | /api/events/id/registrations | List attendees and applicant count |

Data refreshes on focus and every 15 seconds.

## Render

The root render.yaml defines the Flask API and static React site. Create a Render Blueprint from this repository. Supply SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and the deployed API URL for VITE_API_URL when prompted. Because Vite embeds VITE_API_URL at build time, redeploy the frontend after changing that value.

No service credential or .env file belongs in GitHub. The app intentionally has no authentication or authorization, so user switching is a UI selection and all exposed data is public to API callers.

## Vercel deployment

Import this GitHub repository in Vercel and set the project Root Directory to `frontend`. Use the Vite framework preset, `npm ci` as the install command, `npm run build` as the build command, and `dist` as the output directory. `frontend/vercel.json` routes client-side paths back to the React entry point.

Add `VITE_API_URL` to the Vercel Production environment (and Preview if preview builds should use the same API). Set its value to the origin of the deployed Flask service, for example `https://<your-render-service>.onrender.com`, with no trailing slash. The actual Render URL must be copied from the service dashboard. Vite embeds this value during the build, so redeploy after changing it. Production builds reject non-HTTPS API URLs. `frontend/.env.production.example` shows the variable name and expected format.

The Flask service must allow the Vercel site origin through CORS. The current backend allows all origins and the API client sends `Accept: application/json` plus `Content-Type: application/json` for JSON writes. No authorization header is required.

## Checks

Run `npm ci`, `npm test`, and `npm run build` from `frontend/`. Python syntax can be checked from `backend/` with `python -m compileall -q app.py`.
