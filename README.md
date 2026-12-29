# CampusConnect API

A Flask API backed by Supabase. The service exposes event and registration data and allows browser requests from any origin.

## API endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/events` | Browse events |
| GET | `/api/events/<id>` | Read event details |
| POST | `/api/registrations` | Register a user for an event |
| GET | `/api/me/registrations?user_id=<uuid>` | List registrations for a supplied user ID |
| GET | `/api/events/<id>/registrations` | List event registrations and attendee details |

Create a registration with JSON containing `user_id` and `event_id`. The endpoint returns `201` when created and `409` when the user is already registered or the event is full.

This API has no authentication or authorization. User IDs are supplied by the caller, and attendee details are public.

## Local setup

1. Copy `backend/.env.example` to `backend/.env`.
2. Fill in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` using your Supabase project values.
3. From the `backend` directory, create and activate a Python virtual environment, then install dependencies.

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

The local API runs at `http://127.0.0.1:5000`.

## Deploy on Render

The repository includes `render.yaml` for a Render Blueprint. Push the repository to GitHub, create a Blueprint in Render from that repository, then provide `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` when Render prompts for them. The Blueprint uses `backend` as the service root, installs `backend/requirements.txt`, and starts the app with Gunicorn.

Keep `backend/.env` local. The root `.gitignore` excludes it from Git, and Render receives its values through service environment variables.