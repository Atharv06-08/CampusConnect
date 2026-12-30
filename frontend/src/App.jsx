import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight, CalendarDays, Check, ChevronDown, CircleHelp, Clock3, Compass,
  DoorOpen, Edit3, GraduationCap, LayoutDashboard, LoaderCircle, LogOut, Plus,
  Search, Settings2, ShieldCheck, TicketCheck, Trash2, Users, X,
} from "lucide-react";
import { api } from "./api.js";

const normalizeRole = (user) => {
  const role = String(user?.role || "").trim().toLowerCase();
  return role === "attendee" ? "student" : role;
};
const closedStatus = ["closed", "cancelled", "canceled", "completed", "full"];
const eventIsClosed = (event) => closedStatus.includes(String(event.status || "").toLowerCase());

function App() {
  const [role, setRole] = useState(() => localStorage.getItem("cc-role") || "student");
  const [userId, setUserId] = useState(() => localStorage.getItem("cc-user-" + role) || "");
  const [users, setUsers] = useState([]);
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [page, setPage] = useState("events");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [eventEditor, setEventEditor] = useState(null);
  const [attendeeEvent, setAttendeeEvent] = useState(null);
  const [attendeeData, setAttendeeData] = useState(null);
  const [attendeeLoading, setAttendeeLoading] = useState(false);

  const activeUser = users.find((user) => user.id === userId);
  const ownEvents = useMemo(() => events.filter((event) => event.organizer_id === userId), [events, userId]);
  const visibleEvents = useMemo(() => {
    const source = role === "organizer" ? ownEvents : events;
    const query = search.trim().toLowerCase();
    return query ? source.filter((event) => event.title.toLowerCase().includes(query)) : source;
  }, [events, ownEvents, role, search]);
  const activeRegistrations = useMemo(
    () => role === "student" ? registrations.filter((item) => item.user_id === userId) : [],
    [registrations, role, userId],
  );
  const registeredIds = useMemo(() => new Set(activeRegistrations.map((item) => item.event_id)), [activeRegistrations]);

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const results = await Promise.all([api.users(), api.events()]);
      const userRows = results[0];
      setUsers(userRows);
      setEvents(results[1]);
      const matching = userRows.find((user) => user.id === userId && normalizeRole(user) === role);
      const nextUser = matching || userRows.find((user) => normalizeRole(user) === role);
      const nextId = nextUser?.id || "";
      if (nextId !== userId) setUserId(nextId);
      if (role === "student" && nextId) setRegistrations(await api.registrations(nextId));
      else setRegistrations([]);
    } catch (requestError) {
      setError(requestError.message || "CampusConnect could not load data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role, userId]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(true), 15000);
    const onFocus = () => void refresh(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    localStorage.setItem("cc-role", role);
    localStorage.setItem("cc-user-" + role, userId);
    setPage("events");
    setSearch("");
  }, [role, userId]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!attendeeEvent) return undefined;
    let active = true;
    const updateAttendees = async () => {
      try {
        const data = await api.attendees(attendeeEvent.id);
        if (active) setAttendeeData(data);
      } catch (requestError) {
        if (active) setError(requestError.message || "Could not refresh registered students.");
      }
    };
    const interval = window.setInterval(() => void updateAttendees(), 15000);
    window.addEventListener("focus", updateAttendees);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", updateAttendees);
    };
  }, [attendeeEvent]);

  function switchRole(nextRole) {
    const savedId = localStorage.getItem("cc-user-" + nextRole) || "";
    const nextUser = users.find((user) => user.id === savedId && normalizeRole(user) === nextRole)
      || users.find((user) => normalizeRole(user) === nextRole);
    setRole(nextRole);
    setUserId(nextUser?.id || "");
  }

  async function runAction(action, successMessage) {
    setSaving(true);
    setError("");
    try {
      await action();
      await refresh(true);
      setNotice(successMessage);
    } catch (requestError) {
      if (requestError.message === "REGISTRATION_NOT_FOUND") {
        await refresh(true);
        setNotice("That registration was already removed. Your list is up to date.");
      } else {
        setError(requestError.message || "That action could not be completed.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function showAttendees(event) {
    setAttendeeEvent(event);
    setAttendeeData(null);
    setAttendeeLoading(true);
    try {
      setAttendeeData(await api.attendees(event.id));
    } catch (requestError) {
      setError(requestError.message || "Could not load registered students.");
    } finally {
      setAttendeeLoading(false);
    }
  }

  async function saveEvent(values) {
    const action = eventEditor?.id
      ? () => api.updateEvent(eventEditor.id, values)
      : () => api.createEvent({ ...values, organizer_id: userId });
    await runAction(action, eventEditor?.id ? "Event updated." : "Event created.");
    setEventEditor(null);
  }

  const currentEvents = role === "organizer" ? ownEvents : events;
  const availableSeats = currentEvents.reduce((sum, event) => sum + (event.seats_remaining ?? 0), 0);
  const navItems = role === "organizer"
    ? [{ id: "events", label: "My events", icon: LayoutDashboard }]
    : [{ id: "events", label: "Explore events", icon: Compass }, { id: "registrations", label: "My registrations", icon: TicketCheck }];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#home" aria-label="CampusConnect home" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark"><CalendarDays size={19} strokeWidth={2.3} /></span>
          <span>Campus<span>Connect</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button className={"nav-item " + (page === id ? "active" : "")} key={id} onClick={() => setPage(id)}>
              <Icon size={18} />{label}
              {id === "registrations" && activeRegistrations.length > 0 && <span className="nav-count">{activeRegistrations.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <span className="help-icon"><CircleHelp size={17} /></span>
            <div><strong>Need a hand?</strong><span>Find your next campus moment.</span></div>
          </div>
          <div className="sidebar-user">
            <div className="avatar">{activeUser?.email?.slice(0, 1).toUpperCase() || "C"}</div>
            <div className="sidebar-user-copy"><strong>{activeUser?.email || "Choose an account"}</strong><span>{role === "organizer" ? "Organizer" : "Student"} workspace</span></div>
            <LogOut size={16} className="muted-icon" aria-hidden="true" />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>CampusConnect</span><span className="crumb-separator">/</span><strong>{page === "registrations" ? "My registrations" : role === "organizer" ? "Event management" : "Discover"}</strong></div>
          <div className="topbar-actions">
            <div className="role-switch" aria-label="Switch workspace">
              <button className={role === "student" ? "selected" : ""} onClick={() => switchRole("student")}><GraduationCap size={16} />Student</button>
              <button className={role === "organizer" ? "selected" : ""} onClick={() => switchRole("organizer")}><ShieldCheck size={15} />Organizer</button>
            </div>
            <label className="identity-select">
              <span className="sr-only">Active user</span>
              <select aria-label="Active user" value={userId} onChange={(event) => setUserId(event.target.value)}>
                <option value="">Select {role}</option>
                {users.filter((user) => normalizeRole(user) === role).map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
        </header>

        <section className="content-wrap">
          <div className="welcome-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> CAMPUS LIFE, CONNECTED</div>
              <h1>{page === "registrations" ? "Your registrations" : role === "organizer" ? "Make something happen." : "Find your next thing."}</h1>
              <p className="page-subtitle">{page === "registrations" ? "Your plans, all in one place." : role === "organizer" ? "Bring your campus community together." : "Good people. Great events. Your campus."}</p>
            </div>
            <div className="today-chip"><span className="today-icon"><CalendarDays size={16} /></span><span>{new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric" }).format(new Date())}</span></div>
          </div>

          {error && <div className="alert alert-error" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={16} /></button></div>}
          {notice && <div className="alert alert-success" role="status"><Check size={17} /><span>{notice}</span></div>}
          {!activeUser && !loading && <div className="alert alert-info"><Users size={17} /><span>No {role} account is available. Add a row to the existing <code>users</code> table, then refresh.</span></div>}

          <div className="stats-grid">
            <StatCard label={role === "organizer" ? "Your events" : "Campus events"} value={currentEvents.length} icon={CalendarDays} tone="navy" detail="Live from your campus" />
            <StatCard label={role === "organizer" ? "Total applicants" : "Your registrations"} value={role === "organizer" ? ownEvents.reduce((sum, event) => sum + (event.registered_count || 0), 0) : activeRegistrations.length} icon={Users} tone="violet" detail={role === "organizer" ? "Across your events" : "Saved to your plans"} />
            <StatCard label={role === "organizer" ? "Seats available" : "Open seats"} value={availableSeats} icon={TicketCheck} tone="cyan" detail="Capacity updates automatically" />
          </div>

          {page === "registrations" && role === "student" ? (
            <section className="section-block">
              <SectionHeading title="Your upcoming plans" description="Events you have registered for." />
              {loading ? <LoadingState /> : activeRegistrations.length === 0 ? <EmptyState icon={TicketCheck} title="Nothing on your calendar yet" text="Browse events and register to save your spot." action="Explore events" onAction={() => setPage("events")} /> : (
                <div className="registration-list">
                  {activeRegistrations.map((registration) => {
                    const event = registration.events || events.find((item) => item.id === registration.event_id);
                    if (!event) return null;
                    return <div className="registration-row" key={registration.id}>
                      <div className="date-tile"><CalendarDays size={18} /><span>EVENT</span></div>
                      <div className="registration-info"><h3>{event.title}</h3><span>Registration saved · {registration.created_at ? new Date(registration.created_at).toLocaleDateString() : "Recently"}</span></div>
                      <StatusBadge status={event.status} />
                      <button className="button button-quiet danger-text" disabled={saving} onClick={() => runAction(() => api.deregister(registration.user_id, registration.event_id), "Registration removed.")}><X size={15} />Cancel registration</button>
                    </div>;
                  })}
                </div>
              )}
            </section>
          ) : (
            <section className="section-block">
              <div className="section-toolbar">
                <SectionHeading title={role === "organizer" ? "Your events" : "Happening on campus"} description={role === "organizer" ? "Create and manage your events and attendees." : "Find an event that feels like you."} />
                <div className="toolbar-actions">
                  {role === "organizer" && <button className="button button-primary" onClick={() => setEventEditor({})} disabled={!activeUser}><Plus size={17} />Create event</button>}
                  <label className="search-box"><Search size={16} /><input aria-label="Search events" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search events" /></label>
                </div>
              </div>
              {loading ? <LoadingState /> : visibleEvents.length === 0 ? <EmptyState icon={role === "organizer" ? CalendarDays : Compass} title={search ? "No events match that search" : role === "organizer" ? "Your event calendar is clear" : "No events are listed yet"} text={search ? "Try another event title." : role === "organizer" ? "Create an event and invite your campus." : "Check back soon for something new."} action={role === "organizer" && !search ? "Create your first event" : undefined} onAction={() => setEventEditor({})} /> : (
                <div className="event-grid">
                  {visibleEvents.map((event, index) => (
                    <EventCard key={event.id} event={event} role={role} registered={registeredIds.has(event.id)} busy={saving} index={index}
                      onRegister={() => runAction(() => api.register(userId, event.id), "You’re registered. See you there!")}
                      onDeregister={() => runAction(() => api.deregister(userId, event.id), "Registration removed.")}
                      onEdit={() => setEventEditor(event)}
                      onDelete={() => { if (window.confirm("Delete “" + event.title + "” and its registrations?")) void runAction(() => api.deleteEvent(event.id), "Event deleted."); }}
                      onAttendees={() => void showAttendees(event)}
                      onStatus={() => runAction(() => api.updateEvent(event.id, { status: eventIsClosed(event) ? "open" : "closed" }), eventIsClosed(event) ? "Registration opened." : "Event closed to new registrations.")}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          <footer className="page-footer"><span><span className="footer-dot" />Live campus data</span><button onClick={() => void refresh(true)} disabled={refreshing}><LoaderCircle size={14} className={refreshing ? "spin" : ""} />{refreshing ? "Refreshing" : "Refresh"}</button><span className="footer-update">Updates automatically every 15 seconds</span></footer>
        </section>
      </main>

      {eventEditor && <EventEditor event={eventEditor.id ? eventEditor : null} busy={saving} onClose={() => setEventEditor(null)} onSave={saveEvent} />}
      {attendeeEvent && <AttendeeDialog event={attendeeEvent} data={attendeeData} loading={attendeeLoading} onClose={() => { setAttendeeEvent(null); setAttendeeData(null); }} />}
    </div>
  );
}

function StatCard({ label, value, icon: Icon, tone, detail }) {
  return <article className="stat-card"><span className={"stat-icon " + tone}><Icon size={19} /></span><span className="stat-detail">{detail}</span><div className="stat-value">{value}</div><div className="stat-label">{label}</div></article>;
}

function SectionHeading({ title, description }) {
  return <div className="section-heading"><h2>{title}</h2><p>{description}</p></div>;
}

function StatusBadge({ status }) {
  const closed = closedStatus.includes(String(status || "").toLowerCase());
  return <span className={"status-badge " + (closed ? "closed" : "open")}><span />{status || "Open"}</span>;
}

function EventCard({ event, role, registered, busy, index, onRegister, onDeregister, onEdit, onDelete, onAttendees, onStatus }) {
  const closed = eventIsClosed(event);
  const remaining = event.seats_remaining;
  const capacity = event.capacity;
  const percent = capacity > 0 ? Math.min(((event.registered_count || 0) / capacity) * 100, 100) : 0;
  return (
    <article className={"event-card accent-" + (index % 4)}>
      <div className="event-card-top"><div className="event-icon"><CalendarDays size={19} /></div><StatusBadge status={event.status} /></div>
      <h3>{event.title}</h3>
      <div className="event-meta"><span><Users size={15} />{event.registered_count || 0} {role === "organizer" ? "applicants" : "registered"}</span><span><Clock3 size={15} />{remaining == null ? "Open capacity" : remaining + " seats left"}</span></div>
      <div className="capacity-block"><div className="capacity-copy"><span>Capacity</span><strong>{event.registered_count || 0}<span> / {capacity ?? "∞"}</span></strong></div>{capacity != null && <div className="capacity-track"><span style={{ width: percent + "%" }} /></div>}</div>
      {role === "organizer" ? (
        <div className="event-actions organizer-actions">
          <button className="button button-outline" onClick={onAttendees}><Users size={15} />Applicants</button>
          <button className="button button-outline" onClick={onEdit}><Edit3 size={15} />Edit</button>
          <button className="button button-quiet icon-button" aria-label={closed ? "Open registration" : "Close registration"} title={closed ? "Open registration" : "Close registration"} onClick={onStatus}><DoorOpen size={16} /></button>
          <button className="button button-quiet icon-button danger-text" aria-label={"Delete " + event.title} title="Delete event" onClick={onDelete}><Trash2 size={16} /></button>
        </div>
      ) : (
        <div className="event-actions">
          {registered ? <button className="button button-registered" disabled={busy} onClick={onDeregister}><Check size={16} />Registered · Cancel</button> : <button className="button button-primary event-register" disabled={busy || closed || remaining === 0} onClick={onRegister}>{closed ? "Registration closed" : remaining === 0 ? "Event full" : "Register now"}<ArrowUpRight size={16} /></button>}
        </div>
      )}
    </article>
  );
}

function EventEditor({ event, busy, onClose, onSave }) {
  const [title, setTitle] = useState(event?.title || "");
  const [capacity, setCapacity] = useState(event?.capacity ?? 40);
  const [status, setStatus] = useState(event?.status || "open");
  const [formError, setFormError] = useState("");
  function submit(eventObject) {
    eventObject.preventDefault();
    if (!title.trim()) return setFormError("Add an event title.");
    if (!Number.isInteger(Number(capacity)) || Number(capacity) < 1) return setFormError("Capacity must be at least 1.");
    setFormError("");
    void onSave({ title: title.trim(), capacity: Number(capacity), status });
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <section className="modal-card event-modal" role="dialog" aria-modal="true" aria-labelledby="event-modal-title">
      <div className="modal-header"><div><span className="modal-eyebrow">EVENT DETAILS</span><h2 id="event-modal-title">{event ? "Edit event" : "Create an event"}</h2></div><button className="modal-close" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></div>
      <form onSubmit={submit}>
        <label className="form-field">Event title<input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Design Club Meetup" maxLength={160} /></label>
        <label className="form-field">Seat capacity<input type="number" min="1" step="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></label>
        {event && <label className="form-field">Registration status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open</option><option value="closed">Closed</option></select></label>}
        <p className="form-hint"><Settings2 size={14} />Capacity cannot be reduced below current registrations.</p>
        {formError && <div className="form-error" role="alert">{formError}</div>}
        <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? "Saving…" : event ? "Save changes" : "Create event"}<ArrowUpRight size={15} /></button></div>
      </form>
    </section>
  </div>;
}

function AttendeeDialog({ event, data, loading, onClose }) {
  const attendees = data?.attendees || [];
  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <section className="modal-card attendees-modal" role="dialog" aria-modal="true" aria-labelledby="attendees-title">
      <div className="modal-header"><div><span className="modal-eyebrow">EVENT ROSTER</span><h2 id="attendees-title">Registered students</h2><p className="modal-subtitle">{event.title}</p></div><button className="modal-close" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></div>
      <div className="attendee-count"><Users size={17} /><strong>{data?.applicant_count ?? (loading ? "…" : attendees.length)}</strong><span>applicants</span></div>
      {loading ? <LoadingState compact /> : attendees.length === 0 ? <div className="empty-roster">No students have registered yet.</div> : <div className="attendee-list">{attendees.map((row) => <div className="attendee-row" key={row.id}><div className="avatar small">{row.users?.email?.slice(0, 1).toUpperCase() || "S"}</div><div><strong>{row.users?.email || "Student account"}</strong><span>Student ID <code>{row.user_id}</code></span></div><span className="attendee-date">{row.created_at ? new Date(row.created_at).toLocaleDateString() : "Registered"}</span></div>)}</div>}
      <div className="modal-actions"><button className="button button-outline" onClick={onClose}>Done</button></div>
    </section>
  </div>;
}

function LoadingState({ compact = false }) {
  return <div className={"loading-state " + (compact ? "compact" : "")} role="status"><LoaderCircle className="spin" size={20} /><span>Loading campus data…</span></div>;
}

function EmptyState({ icon: Icon, title, text, action, onAction }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={22} /></span><h3>{title}</h3><p>{text}</p>{action && <button className="button button-primary" onClick={onAction}><Plus size={16} />{action}</button>}</div>;
}

export default App;
