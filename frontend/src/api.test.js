import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, API_URL } from "./api.js";

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Flask API transport", () => {
  it("uses the configured base URL and JSON accept header for reads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ id: "u1" }]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.users()).resolves.toEqual([{ id: "u1" }]);
    expect(fetchMock).toHaveBeenCalledWith(API_URL + "/api/users", expect.objectContaining({
      headers: expect.objectContaining({ Accept: "application/json" }),
    }));
  });

  it("sends registration with POST, JSON headers, and the expected body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "r1" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.register("student-1", "event-1")).resolves.toEqual({ id: "r1" });
    expect(fetchMock).toHaveBeenCalledWith(API_URL + "/api/registrations", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Accept: "application/json",
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({ user_id: "student-1", event_id: "event-1" }),
    }));
  });

  it("sends deregistration with DELETE and accepts an empty 204 response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.deregister("student-1", "event-1")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(API_URL + "/api/registrations", expect.objectContaining({
      method: "DELETE",
      headers: expect.objectContaining({ "Content-Type": "application/json" }),
      body: JSON.stringify({ user_id: "student-1", event_id: "event-1" }),
    }));
  });

  it("preserves Flask conflict errors for full or duplicate registrations", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "EVENT_FULL" }), {
      status: 409,
      headers: { "Content-Type": "application/json" },
    })));
    await expect(api.register("student-1", "event-1")).rejects.toThrow("EVENT_FULL");
  });

  it("turns network failures into a readable connection error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api.users()).rejects.toThrow(/Could not reach the Flask API/);
  });
});
