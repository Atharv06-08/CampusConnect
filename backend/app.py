import os

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client


load_dotenv()

app = Flask(__name__)

# Keep the existing Supabase connection configuration.
supabase: Client = create_client(
    os.environ.get("SUPABASE_URL"),
    os.environ.get("SUPABASE_PUBLISHABLE_KEY"),
)


@app.after_request
def enable_cors(response):
    """Allow browser clients hosted on any origin to call this API."""
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Max-Age"] = "86400"
    return response


def error_response(message, status_code):
    """Return API errors in a consistent JSON format."""
    return jsonify({"error": message}), status_code


def supabase_error_response(error):
    """Convert a Supabase/PostgREST error into a JSON response."""
    message = getattr(error, "message", None) or str(error)
    return error_response(message, 500)


def find_event(event_id, columns="*"):
    """Fetch one event by its UUID, or return None when it does not exist."""
    result = (
        supabase.table("events")
        .select(columns)
        .eq("id", event_id)
        .limit(1)
        .execute()
    )
    return result.data[0] if result.data else None


@app.get("/")
def index():
    return jsonify(
        {
            "message": "CampusConnect API",
            "endpoints": {
                "browse_events": "GET /api/events",
                "event_details": "GET /api/events/<id>",
                "create_registration": "POST /api/registrations",
                "user_registrations": "GET /api/me/registrations?user_id=<uuid>",
                "event_attendees": "GET /api/events/<id>/registrations",
            },
        }
    ), 200


@app.get("/api/events")
def list_events():
    """Return all events for browsing."""
    try:
        result = supabase.table("events").select("*").execute()
        return jsonify(result.data), 200
    except APIError as error:
        return supabase_error_response(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    """Return details for a single event."""
    try:
        event = find_event(event_id)
        if event is None:
            return error_response("Event not found", 404)
        return jsonify(event), 200
    except APIError as error:
        return supabase_error_response(error)


@app.post("/api/registrations")
def create_registration():
    """Register a user for an event, returning 409 for conflicts."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response("A JSON request body is required", 400)

    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not user_id or not event_id:
        return error_response("user_id and event_id are required", 400)

    try:
        event = find_event(event_id, "id,capacity")
        if event is None:
            return error_response("Event not found", 404)

        existing = (
            supabase.table("registrations")
            .select("id")
            .eq("user_id", user_id)
            .eq("event_id", event_id)
            .limit(1)
            .execute()
        )
        if existing.data:
            return error_response("User is already registered for this event", 409)

        capacity = event.get("capacity")
        if capacity is not None:
            registrations = (
                supabase.table("registrations")
                .select("id")
                .eq("event_id", event_id)
                .execute()
            )
            if len(registrations.data) >= capacity:
                return error_response("Event capacity has been reached", 409)

        created = (
            supabase.table("registrations")
            .insert({"user_id": user_id, "event_id": event_id})
            .execute()
        )
        if not created.data:
            return error_response("Registration could not be created", 500)
        return jsonify(created.data[0]), 201
    except APIError as error:
        if getattr(error, "code", None) == "23505":
            return error_response("User is already registered for this event", 409)
        return supabase_error_response(error)


@app.get("/api/me/registrations")
def list_user_registrations():
    """Return registrations and event details for the supplied user UUID."""
    user_id = request.args.get("user_id")
    if not user_id:
        return error_response("user_id query parameter is required", 400)

    try:
        result = (
            supabase.table("registrations")
            .select("*, events(*)")
            .eq("user_id", user_id)
            .execute()
        )
        return jsonify(result.data), 200
    except APIError as error:
        return supabase_error_response(error)


@app.get("/api/events/<event_id>/registrations")
def list_event_registrations(event_id):
    """Return the registrations and attendee details for an event."""
    try:
        event = find_event(event_id, "id")
        if event is None:
            return error_response("Event not found", 404)

        result = (
            supabase.table("registrations")
            .select("*, users(id,email,role)")
            .eq("event_id", event_id)
            .execute()
        )
        return jsonify(result.data), 200
    except APIError as error:
        return supabase_error_response(error)


if __name__ == "__main__":
    app.run(debug=True)