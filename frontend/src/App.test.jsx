import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({
  users: vi.fn(),
  events: vi.fn(),
  registrations: vi.fn(),
  register: vi.fn(),
  deregister: vi.fn(),
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
  attendees: vi.fn(),
}));
vi.mock("./api.js", () => ({ api: apiMock }));

import App from "./App.jsx";

const student = { id: "student-1", email: "maya@campus.edu", role: "attendee" };
const organizer = { id: "organizer-1", email: "lee@campus.edu", role: "organizer" };
const eventOne = { id: "event-1", organizer_id: "organizer-1", title: "Design Social", capacity: 8, status: "open", registered_count: 2, seats_remaining: 6 };
let events;
let registrations;

function resetApi() {
  events = [{ ...eventOne }];
  registrations = [];
  apiMock.users.mockResolvedValue([student, organizer]);
  apiMock.events.mockImplementation(async (organizerId) => organizerId ? events.filter((event) => event.organizer_id === organizerId) : events);
  apiMock.registrations.mockImplementation(async () => registrations);
  apiMock.register.mockImplementation(async (userId, eventId) => {
    if (registrations.some((row) => row.event_id === eventId)) throw new Error("Already registered");
    const row = { id: "reg-1", user_id: userId, event_id: eventId, created_at: new Date().toISOString(), events: events.find((event) => event.id === eventId) };
    registrations = [...registrations, row];
    return row;
  });
  apiMock.deregister.mockImplementation(async (userId, eventId) => {
    registrations = registrations.filter((row) => !(row.user_id === userId && row.event_id === eventId));
  });
  apiMock.createEvent.mockImplementation(async (payload) => {
    const created = { id: "event-2", registered_count: 0, seats_remaining: payload.capacity, ...payload };
    events = [...events, created];
    return created;
  });
  apiMock.updateEvent.mockImplementation(async (eventId, changes) => {
    events = events.map((event) => event.id === eventId ? { ...event, ...changes } : event);
    return events.find((event) => event.id === eventId);
  });
  apiMock.deleteEvent.mockImplementation(async (eventId) => {
    events = events.filter((event) => event.id !== eventId);
  });
  apiMock.attendees.mockResolvedValue({
    applicant_count: 1,
    attendees: [{ id: "reg-x", user_id: "student-1", users: student }],
  });
  window.localStorage.clear();
}

beforeEach(() => {
  resetApi();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(cleanup);

describe("CampusConnect workflows", () => {
  it("switches between student and organizer identities", async () => {
    render(<App />);
    expect(await screen.findByText("Find your next thing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^organizer$/i }));
    expect(await screen.findByText("Make something happen.")).toBeInTheDocument();
    expect(screen.getAllByText("Your events").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /^student$/i }));
    expect(await screen.findByText("Find your next thing.")).toBeInTheDocument();
  });

  it("registers and deregisters a student for an event", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /register now/i }));
    await waitFor(() => expect(apiMock.register).toHaveBeenCalledWith("student-1", "event-1"));
    fireEvent.click(screen.getByRole("button", { name: /my registrations/i }));
    expect(await screen.findByText("Your upcoming plans")).toBeInTheDocument();
    expect(screen.getByText("Design Social")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancel registration/i }));
    await waitFor(() => expect(apiMock.deregister).toHaveBeenCalledWith("student-1", "event-1"));
  });

  it("hides stale registration rows after switching the active student", async () => {
    const otherStudent = { id: "student-2", email: "sam@campus.edu", role: "attendee" };
    apiMock.users.mockResolvedValue([student, otherStudent, organizer]);
    registrations = [{ id: "reg-1", user_id: "student-1", event_id: "event-1", events: eventOne }];
    render(<App />);
    await screen.findByText("Design Social");
    fireEvent.click(await screen.findByRole("button", { name: /my registrations/i }));
    expect(await screen.findByText("Your upcoming plans")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel registration/i })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Active user" }), { target: { value: "student-2" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /cancel registration/i })).not.toBeInTheDocument());
    expect(await screen.findByRole("button", { name: /register now/i })).toBeInTheDocument();
  });

  it("refreshes the UI when a registration was already removed", async () => {
    registrations = [{ id: "reg-1", user_id: "student-1", event_id: "event-1", events: eventOne }];
    apiMock.deregister.mockImplementation(async () => {
      registrations = [];
      throw new Error("REGISTRATION_NOT_FOUND");
    });
    render(<App />);
    await screen.findByText("Design Social");
    fireEvent.click(screen.getByRole("button", { name: /my registrations/i }));
    fireEvent.click(await screen.findByRole("button", { name: /cancel registration/i }));
    expect(await screen.findByText("That registration was already removed. Your list is up to date.")).toBeInTheDocument();
    expect(screen.queryByText("REGISTRATION_NOT_FOUND")).not.toBeInTheDocument();
  });

  it("blocks full and closed events in the student interface", async () => {
    events = [
      { ...eventOne, id: "full-event", title: "Full Workshop", capacity: 2, registered_count: 2, seats_remaining: 0 },
      { ...eventOne, id: "closed-event", title: "Closed Workshop", status: "closed", seats_remaining: 6 },
    ];
    apiMock.events.mockResolvedValue(events);
    render(<App />);
    const fullCard = (await screen.findByText("Full Workshop")).closest("article");
    const closedCard = screen.getByText("Closed Workshop").closest("article");
    expect(within(fullCard).getByRole("button", { name: /event full/i })).toBeDisabled();
    expect(within(closedCard).getByRole("button", { name: /registration closed/i })).toBeDisabled();
    expect(apiMock.register).not.toHaveBeenCalled();
  });

  it("creates, edits, closes, reopens, and deletes organizer events", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /^organizer$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^create event$/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Design Club Meetup"), { target: { value: "Robotics Night" } });
    fireEvent.change(screen.getByLabelText("Seat capacity"), { target: { value: "20" } });
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^create event$/i }));
    await waitFor(() => expect(apiMock.createEvent).toHaveBeenCalledWith(expect.objectContaining({
      title: "Robotics Night", capacity: 20, organizer_id: "organizer-1",
    })));

    const roboticsCard = (await screen.findByText("Robotics Night")).closest("article");
    fireEvent.click(within(roboticsCard).getByRole("button", { name: "Close registration" }));
    await waitFor(() => expect(apiMock.updateEvent).toHaveBeenCalledWith("event-2", { status: "closed" }));

    const closedCard = screen.getByText("Robotics Night").closest("article");
    fireEvent.click(within(closedCard).getByRole("button", { name: "Open registration" }));
    await waitFor(() => expect(apiMock.updateEvent).toHaveBeenCalledWith("event-2", { status: "open" }));

    const openCard = screen.getByText("Robotics Night").closest("article");
    fireEvent.click(within(openCard).getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Design Club Meetup"), { target: { value: "Robotics Expo" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(apiMock.updateEvent).toHaveBeenCalledWith("event-2", {
      title: "Robotics Expo", capacity: 20, status: "open",
    }));

    const editedCard = screen.getByText("Robotics Expo").closest("article");
    fireEvent.click(within(editedCard).getByRole("button", { name: "Delete Robotics Expo" }));
    await waitFor(() => expect(apiMock.deleteEvent).toHaveBeenCalledWith("event-2"));
    expect(screen.queryByText("Robotics Expo")).not.toBeInTheDocument();
  });

  it("shows attendee details and applicant counts", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /^organizer$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /applicants/i }));
    expect(await screen.findByText("maya@campus.edu")).toBeInTheDocument();
    expect(screen.getByText("applicants")).toBeInTheDocument();
    expect(apiMock.attendees).toHaveBeenCalledWith("event-1");
  });
});
