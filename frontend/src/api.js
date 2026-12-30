const configuredApiUrl = (import.meta.env.VITE_API_URL || "").trim();
export const API_URL = (configuredApiUrl || (import.meta.env.DEV ? "http://127.0.0.1:5000" : "")).replace(/\/+$/, "");

if (API_URL && import.meta.env.PROD) {
  let parsedApiUrl;
  try {
    parsedApiUrl = new URL(API_URL);
  } catch {
    throw new Error("VITE_API_URL must be a valid absolute URL.");
  }
  if (parsedApiUrl.protocol !== "https:") {
    throw new Error("VITE_API_URL must use HTTPS in production.");
  }
}

async function request(path, options = {}) {
  if (!API_URL) {
    throw new Error("Set VITE_API_URL to the HTTPS URL of the deployed Flask API.");
  }

  let response;
  try {
    response = await fetch(API_URL + path, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error("Could not reach the Flask API. Check VITE_API_URL and backend availability.");
  }

  if (response.status === 204) return null;
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    throw new Error(data?.error || data?.message || text || "Request failed (" + response.status + ")");
  }
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const api = {
  users: () => request("/api/users"),
  events: (organizerId) => request("/api/events" + (organizerId ? "?organizer_id=" + encodeURIComponent(organizerId) : "")),
  createEvent: (event) => request("/api/events", json("POST", event)),
  updateEvent: (eventId, changes) => request("/api/events/" + encodeURIComponent(eventId), json("PATCH", changes)),
  deleteEvent: (eventId) => request("/api/events/" + encodeURIComponent(eventId), { method: "DELETE" }),
  registrations: (userId) => request("/api/me/registrations?user_id=" + encodeURIComponent(userId)),
  register: (userId, eventId) => request("/api/registrations", json("POST", { user_id: userId, event_id: eventId })),
  deregister: (userId, eventId) => request("/api/registrations", json("DELETE", { user_id: userId, event_id: eventId })),
  attendees: (eventId) => request("/api/events/" + encodeURIComponent(eventId) + "/registrations"),
};
