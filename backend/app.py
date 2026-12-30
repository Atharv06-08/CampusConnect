import os

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client


load_dotenv()

app = Flask(__name__)
supabase: Client = create_client(
    os.environ.get("SUPABASE_URL"),
    os.environ.get("SUPABASE_PUBLISHABLE_KEY"),
)


@app.after_request
def enable_cors(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Max-Age"] = "86400"
    return response


def error_response(message, status_code):
    return jsonify({"error": message}), status_code


def supabase_error_response(error):
    message = getattr(error, "message", None) or str(error)
    code = getattr(error, "code", None)

    if code in {"23505", "P0001"} or any(
        marker in message.upper()
        for marker in ("EVENT_FULL", "EVENT_CLOSED", "ALREADY_REGISTERED", "CAPACITY")
    ):
        return error_response(message, 409)
    if code == "P0002" or "EVENT_NOT_FOUND" in message.upper():
        return error_response(message, 404)
    if code in {"42883", "PGRST202"} or (
        "FUNCTION" in message.upper()
        and any(marker in message.upper() for marker in ("DOES NOT EXIST", "NOT FOUND", "COULD NOT FIND"))
    ):
        return error_response(
            "The atomic registration migration has not been applied to Supabase.", 503
        )
    return error_response(message, 500)


def find_event(event_id, columns="*"):
    result = (
        supabase.table("events")
        .select(columns)
        .eq("id", event_id)
        .limit(1)
        .execute()
    )
    return result.data[0] if result.data else None


def event_registration_count(event_id):
    result = (
        supabase.table("registrations")
        .select("id", count="exact", head=True)
        .eq("event_id", event_id)
        .execute()
    )
    return result.count or 0


def include_availability(event):
    count = event_registration_count(event["id"])
    capacity = event.get("capacity")
    return {
        **event,
        "registered_count": count,
        "seats_remaining": max(capacity - count, 0) if capacity is not None else None,
    }


@app.get("/")
def index():
    return jsonify({"message": "CampusConnect API"}), 200


@app.get("/api/users")
def list_users():
    try:
        result = supabase.table("users").select("id,email,role").order("email").execute()
        return jsonify(result.data), 200
    except APIError as error:
        return supabase_error_response(error)


@app.get("/api/events")
def list_events():
    organizer_id = request.args.get("organizer_id")
    try:
        query = supabase.table("events").select("*")
        if organizer_id:
            query = query.eq("organizer_id", organizer_id)
        result = query.order("title").execute()
        return jsonify([include_availability(event) for event in result.data]), 200
    except APIError as error:
        return supabase_error_response(error)


@app.get("/api/events/<event_id>")
def get_event(event_id):
    try:
        event = find_event(event_id)
        if event is None:
            return error_response("Event not found", 404)
        return jsonify(include_availability(event)), 200
    except APIError as error:
        return supabase_error_response(error)


@app.post("/api/events")
def create_event():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response("A JSON request body is required", 400)

    title = str(payload.get("title", "")).strip()
    organizer_id = payload.get("organizer_id")
    try:
        capacity = int(payload.get("capacity"))
    except (TypeError, ValueError):
        return error_response("capacity must be a positive integer", 400)
    if not title or not organizer_id or capacity < 1:
        return error_response("title, organizer_id, and positive capacity are required", 400)

    try:
        result = (
            supabase.table("events")
            .insert({
                "title": title,
                "organizer_id": organizer_id,
                "capacity": capacity,
                "status": "open",
            })
            .execute()
        )
        return jsonify(include_availability(result.data[0])), 201
    except APIError as error:
        return supabase_error_response(error)


@app.patch("/api/events/<event_id>")
def update_event(event_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not payload:
        return error_response("A non-empty JSON request body is required", 400)

    title = payload.get("title")
    status = payload.get("status")
    capacity = payload.get("capacity")
    if title is not None and not str(title).strip():
        return error_response("title cannot be empty", 400)
    if status is not None and not str(status).strip():
        return error_response("status cannot be empty", 400)
    if capacity is not None:
        try:
            capacity = int(capacity)
        except (TypeError, ValueError):
            return error_response("capacity must be a positive integer", 400)
        if capacity < 1:
            return error_response("capacity must be a positive integer", 400)

    try:
        result = supabase.rpc("campusconnect_update_event", {
            "p_event_id": event_id,
            "p_title": str(title).strip() if title is not None else None,
            "p_capacity": capacity,
            "p_status": str(status).strip().lower() if status is not None else None,
        }).execute()
        event = result.data
        if isinstance(event, list):
            event = event[0] if event else None
        if not event:
            return error_response("Event not found", 404)
        return jsonify(include_availability(event)), 200
    except APIError as error:
        return supabase_error_response(error)


@app.delete("/api/events/<event_id>")
def delete_event(event_id):
    try:
        result = supabase.rpc(
            "campusconnect_delete_event", {"p_event_id": event_id}
        ).execute()
        if result.data is False or result.data is None:
            return error_response("Event not found", 404)
        return "", 204
    except APIError as error:
        return supabase_error_response(error)


@app.post("/api/registrations")
def create_registration():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error_response("A JSON request body is required", 400)
    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not user_id or not event_id:
        return error_response("user_id and event_id are required", 400)

    try:
        result = supabase.rpc("campusconnect_register", {
            "p_user_id": user_id,
            "p_event_id": event_id,
        }).execute()
        return jsonify(result.data), 201
    except APIError as error:
        return supabase_error_response(error)


@app.delete("/api/registrations")
def delete_registration():
    payload = request.get_json(silent=True) or {}
    user_id = payload.get("user_id") or request.args.get("user_id")
    event_id = payload.get("event_id") or request.args.get("event_id")
    if not user_id or not event_id:
        return error_response("user_id and event_id are required", 400)

    try:
        result = supabase.rpc("campusconnect_unregister", {
            "p_user_id": user_id,
            "p_event_id": event_id,
        }).execute()
        if not result.data:
            return error_response("Registration not found", 404)
        return jsonify(result.data), 200
    except APIError as error:
        return supabase_error_response(error)


@app.get("/api/me/registrations")
def list_user_registrations():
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
        return jsonify({"attendees": result.data, "applicant_count": len(result.data)}), 200
    except APIError as error:
        return supabase_error_response(error)


if __name__ == "__main__":
    app.run(debug=True)
