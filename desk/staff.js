/* Fedok 144 Suites · Staff desk — reception dashboard (vanilla JS, no eval/base64)
   API: credentials include, cookie session, CSRF on mutations. */
(() => {
  const CFG = window.FEDOK_STAFF_CONFIG || {};
  const API_BASE = String(CFG.apiBase || "https://fedok144-api.lawrenceebialex.workers.dev").replace(/\/+$/, "");
  const EP = Object.assign({
    health: "/health",
    me: "/api/auth/me",
    login: "/api/auth/login",
    logout: "/api/auth/logout",
    summary: "/api/reports/dashboard",
    rooms: "/api/config/rooms",
    reservations: "/api/reservations"
  }, CFG.endpoints || {});
  const TIMEOUT_MS = 10000;
  const TZ = "Africa/Lagos";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const setState = (el, s) => el && el.setAttribute("data-state", s);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const hhmm = () =>
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const todayLagos = () =>
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  let csrfToken = null;
  let staffUser = null;

  class ApiError extends Error {
    constructor(kind, status, body) {
      super(kind);
      this.kind = kind;
      this.status = status;
      this.body = body;
    }
  }

  function readCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|;\\s*)" + name.replace(/[$()*+./?[\\]^{|}-]/g, "\\$&") + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  async function request(key, opts = {}) {
    const path = EP[key];
    if (!API_BASE || !path) throw new ApiError("config");
    const url = new URL(path, API_BASE + "/");
    Object.entries(opts.params || {}).forEach(([k, v]) => {
      if (v != null && v !== "") url.searchParams.set(k, v);
    });
    const method = (opts.method || "GET").toUpperCase();
    const headers = { Accept: "application/json", ...(opts.headers || {}) };
    if (opts.body != null) headers["Content-Type"] = "application/json";
    const csrf = csrfToken || readCookie("fedok_csrf");
    if (csrf && !["GET", "HEAD", "OPTIONS"].includes(method)) headers["X-CSRF-Token"] = csrf;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: opts.body != null ? JSON.stringify(opts.body) : undefined,
        signal: ctl.signal,
        credentials: "include"
      });
      if (res.status === 204) return null;
      let data = null;
      try { data = await res.json(); } catch (_) { data = null; }
      if (data && data.csrf_token) csrfToken = data.csrf_token;
      if (!res.ok) throw new ApiError("http", res.status, data);
      return data;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(e.name === "AbortError" ? "timeout" : "network");
    } finally {
      clearTimeout(timer);
    }
  }

  function explain(e) {
    if (!e) return "";
    if (e.kind === "config") return "API is not configured.";
    if (e.kind === "timeout") return "The service took too long to respond.";
    if (e.kind === "network") return "Could not reach the service.";
    if (e.kind === "http") {
      if (e.status === 401) return "Sign in is required.";
      if (e.status === 403) return (e.body && e.body.message) || "You do not have permission for this.";
      if (e.status === 429) return "Too many attempts. Try again later.";
      const msg = e.body && (e.body.message || e.body.error);
      return msg ? String(msg) : "Service error (HTTP " + e.status + ").";
    }
    return "Something went wrong.";
  }

  function mapDash(d) {
    d = d || {};
    const occ = d.occupancy || {};
    const res = d.reservations || {};
    return [d.arrivals, d.departures, d.guests_checked_in, occ.available_rooms, occ.occupied_rooms, res.pending];
  }

  function mapOps(roomsPayload, arrivals, departures, inHouse, pending) {
    const rooms = (roomsPayload && roomsPayload.rooms) || [];
    let available = 0, occupied = 0;
    rooms.forEach((r) => {
      if (r.is_active === false) return;
      if (r.operational_status === "available") available++;
      else if (r.operational_status === "occupied") occupied++;
    });
    return [arrivals.length, departures.length, inHouse.length, available, occupied, pending.length];
  }

  function toneFor(status) {
    const s = String(status || "").toLowerCase();
    if (s === "checked_in" || s === "confirmed") return "ok";
    if (s === "pending") return "pending";
    if (s === "cancelled" || s === "no_show") return "bad";
    return "off";
  }

  function mapResRow(r) {
    return {
      guest: r.guest_name || "—",
      room: r.category_name || "—",
      stay: (r.check_in_date || "—") + " → " + (r.check_out_date || "—"),
      status: r.status || "—",
      tone: toneFor(r.status),
      reference: r.booking_reference
    };
  }

  function mapMov(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.reservations) || [];
    return list.map(mapResRow);
  }

  function normStatus(s) {
    return ({ available: "available", occupied: "occupied", maintenance: "maintenance", out_of_service: "out" })[String(s || "").toLowerCase().replace(/[\s-]+/g, "_")] || "unknown";
  }

  function mapRoom(r) {
    return {
      number: r.room_number != null ? r.room_number : r.id,
      category: r.category_name || null,
      floor: r.floor != null ? r.floor : null,
      status: normStatus(r.operational_status),
      occupied: r.operational_status === "occupied" ? true : r.operational_status === "available" ? false : null
    };
  }

  function tick() {
    const d = new Date();
    const f = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o }).format(d);
    if ($("#today")) $("#today").textContent = f({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if ($("#clock")) $("#clock").textContent = hhmm() + " Yenagoa";
    const h = +f({ hour: "2-digit", hour12: false });
    if ($("#greet")) $("#greet").textContent = (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + " · Reception";
  }
  tick();
  setInterval(tick, 30000);

  const pill = $("#conn");
  const LABEL = { connecting: "Connecting…", connected: "Connected", disconnected: "Disconnected" };
  function setConn(s, why) {
    if (!pill) return;
    pill.dataset.s = s;
    if ($("#connText")) $("#connText").textContent = LABEL[s] || s;
    pill.disabled = s === "connecting";
    pill.title = s === "disconnected" ? (why ? why + " " : "") + "Select to retry." : s === "connected" ? "The service has responded." : "Checking the service…";
  }
  pill && pill.addEventListener("click", () => (staffUser ? loadAll() : showLogin()));

  function renderChrome() {
    const av = $(".avatar");
    const foot = $(".side-foot p");
    if (staffUser) {
      const name = staffUser.display_name || staffUser.full_name || staffUser.username || "?";
      if (av) {
        av.textContent = name.trim().charAt(0).toUpperCase() || "—";
        av.title = name + " · " + staffUser.role + " (click to sign out)";
        av.style.cursor = "pointer";
      }
      if (foot) foot.textContent = name + " · " + staffUser.role;
      document.body.dataset.role = staffUser.role || "";
    } else {
      if (av) {
        av.textContent = "—";
        av.title = "Sign in";
        av.style.cursor = "pointer";
      }
      if (foot) foot.textContent = "Staff sign-in required";
      document.body.dataset.role = "";
    }
  }

  async function ensureSession() {
    try {
      const data = await request("me");
      staffUser = data && data.staff ? data.staff : null;
      csrfToken = csrfToken || readCookie("fedok_csrf");
      renderChrome();
      return staffUser;
    } catch (e) {
      staffUser = null;
      renderChrome();
      if (e.kind === "http" && e.status === 401) return null;
      throw e;
    }
  }

  async function doLogin(username, password) {
    const data = await request("login", { method: "POST", body: { username, password } });
    if (data && data.csrf_token) csrfToken = data.csrf_token;
    staffUser = data && data.staff ? data.staff : null;
    renderChrome();
    return staffUser;
  }

  async function doLogout() {
    try { await request("logout", { method: "POST" }); } catch (_) {}
    csrfToken = null;
    staffUser = null;
    renderChrome();
  }

  function ensureLoginOverlay() {
    let ov = $("#loginOverlay");
    if (ov) return ov;
    ov = el("div", "login-overlay");
    ov.id = "loginOverlay";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-labelledby", "loginTitle");
    ov.innerHTML =
      '<div class="login-card">' +
      '<p class="login-brand">Fedok 144 · Staff</p>' +
      '<h2 id="loginTitle">Sign in</h2>' +
      '<p class="login-sub">Reception requires a staff account.</p>' +
      '<form id="loginForm" novalidate>' +
      '<div class="field" id="loginUserField"><label for="loginUser">Username</label>' +
      '<input class="input" id="loginUser" name="username" autocomplete="username" required></div>' +
      '<div class="field" id="loginPwField"><label for="loginPw">Password</label>' +
      '<input class="input" id="loginPw" name="password" type="password" autocomplete="current-password" required></div>' +
      '<p class="msg" id="loginMsg" role="alert"></p>' +
      '<button class="btn btn-primary" type="submit" id="loginBtn">Sign in</button>' +
      "</form>" +
      '<p class="login-foot">Cookie session only. Passwords are never stored in the browser.</p>' +
      "</div>";
    document.body.append(ov);
    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const u = $("#loginUser").value.trim();
      const p = $("#loginPw").value;
      const msg = $("#loginMsg");
      const btn = $("#loginBtn");
      msg.textContent = "";
      if ($("#loginUserField")) $("#loginUserField").classList.toggle("err", !u);
      if ($("#loginPwField")) $("#loginPwField").classList.toggle("err", !p);
      if (!u || !p) {
        msg.textContent = "Username and password are required.";
        return;
      }
      btn.disabled = true;
      btn.textContent = "Signing in…";
      try {
        await doLogin(u, p);
        hideLogin();
        $("#loginPw").value = "";
        await loadAll();
      } catch (err) {
        msg.textContent = explain(err) || "Sign-in failed.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign in";
      }
    });
    return ov;
  }

  function showLogin() {
    ensureLoginOverlay().classList.add("on");
    setTimeout(() => $("#loginUser") && $("#loginUser").focus(), 40);
  }
  function hideLogin() {
    const ov = $("#loginOverlay");
    if (ov) ov.classList.remove("on");
  }

  $(".avatar") &&
    $(".avatar").addEventListener("click", async () => {
      if (staffUser) {
        if (confirm("Sign out?")) {
          await doLogout();
          clearDash();
          showLogin();
        }
      } else showLogin();
    });

  function clearDash() {
    $$("[data-v]", $(".stats")).forEach((dd) => {
      dd.textContent = "—";
      dd.classList.add("nodata");
    });
    setState($(".stats"), "error");
    setState($("#movements"), "error");
    if ($("#mvErr")) $("#mvErr").textContent = "Sign in is required.";
    setState($("#roomMap"), "error");
    if ($("#roomErrP")) $("#roomErrP").textContent = "Sign in is required.";
    if ($("#roomTools")) $("#roomTools").hidden = true;
  }

  const statsEl = $(".stats");
  const note = $("#statsNote");
  function say(text, retry) {
    if (!note) return;
    note.textContent = text;
    if (retry) {
      const b = el("button", "btn btn-secondary btn-sm", "Try again");
      b.type = "button";
      b.addEventListener("click", () => loadAll());
      note.append(b);
    }
  }
  function paint(vals) {
    let any = false;
    $$("[data-v]", statsEl).forEach((dd, i) => {
      const v = vals[i];
      const n = v == null || v === "" ? NaN : Number(v);
      dd.classList.toggle("nodata", !Number.isFinite(n));
      dd.textContent = Number.isFinite(n) ? n.toLocaleString("en-NG") : "—";
      any = any || Number.isFinite(n);
    });
    return any;
  }

  async function loadSummary() {
    setState(statsEl, "loading");
    say("Updating…");
    try {
      if (staffUser && staffUser.role === "manager") {
        try {
          const dash = await request("summary", { params: { date: todayLagos() } });
          const any = paint(mapDash(dash));
          setState(statsEl, "ready");
          say(any ? "Updated " + hhmm() + " · management report" : "No figures for this period.");
          return "ok";
        } catch (e) {
          if (!(e.kind === "http" && (e.status === 403 || e.status === 401))) throw e;
        }
      }
      const today = todayLagos();
      const [roomsP, arrP, pendP, inP] = await Promise.all([
        request("rooms"),
        request("reservations", { params: { from: today, to: today } }),
        request("reservations", { params: { status: "pending" } }),
        request("reservations", { params: { status: "checked_in" } })
      ]);
      const arrivals = ((arrP && arrP.reservations) || []).filter(
        (r) => r.check_in_date === today && !["cancelled", "no_show"].includes(r.status)
      );
      const inHouse = (inP && inP.reservations) || [];
      const pending = (pendP && pendP.reservations) || [];
      const departures = inHouse.filter(
        (r) => r.check_out_date === today && !["cancelled", "no_show"].includes(r.status)
      );
      const any = paint(mapOps(roomsP, arrivals, departures, inHouse, pending));
      setState(statsEl, "ready");
      say(any ? "Updated " + hhmm() + " · operations view" : "No figures reported.");
      return "ok";
    } catch (e) {
      $$("[data-v]", statsEl).forEach((dd) => {
        dd.textContent = "—";
        dd.classList.add("nodata");
      });
      setState(statsEl, "error");
      say(explain(e), true);
      return e;
    }
  }

  function rowEl(x) {
    const tr = el("tr");
    [x.guest, x.room, x.stay].forEach((t) => tr.append(el("td", null, t ?? "—")));
    const s = el("td");
    const b = el("span", "badge " + ({ ok: "b-ok", pending: "b-pend", bad: "b-bad" }[x.tone] || "b-off"), x.status ?? "—");
    s.append(b);
    tr.append(s, el("td"));
    return tr;
  }

  let tab = "arrivals";
  let mvSeq = 0;
  const TITLES = { arrivals: "No arrivals expected", departures: "No departures expected", inhouse: "No guests in house" };

  async function loadMovements() {
    const seq = ++mvSeq;
    const r = $("#movements");
    const rows = $("#rows");
    setState(r, "loading");
    if (rows) rows.replaceChildren();
    try {
      const today = todayLagos();
      let data;
      if (tab === "arrivals") {
        data = await request("reservations", { params: { from: today, to: today } });
        data = {
          reservations: ((data && data.reservations) || []).filter(
            (rr) => rr.check_in_date === today && !["cancelled", "no_show"].includes(rr.status)
          )
        };
      } else if (tab === "inhouse") {
        data = await request("reservations", { params: { status: "checked_in" } });
      } else {
        data = await request("reservations", { params: { status: "checked_in" } });
        data = {
          reservations: ((data && data.reservations) || []).filter(
            (rr) => rr.check_out_date === today && !["cancelled", "no_show"].includes(rr.status)
          )
        };
      }
      const list = mapMov(data);
      if (seq !== mvSeq) return "ok";
      list.forEach((x) => rows && rows.append(rowEl(x)));
      if ($("#emTitle")) $("#emTitle").textContent = TITLES[tab];
      setState(r, list.length ? "ready" : "empty");
      return "ok";
    } catch (e) {
      if (seq === mvSeq) {
        if ($("#mvErr")) $("#mvErr").textContent = explain(e);
        setState(r, "error");
      }
      return e;
    }
  }

  $$("[role=tab]").forEach((t) =>
    t.addEventListener("click", () => {
      $$("[role=tab]").forEach((x) => x.setAttribute("aria-selected", x === t));
      tab = t.dataset.tab;
      if ($("#movements")) $("#movements").setAttribute("aria-labelledby", t.id);
      loadMovements();
    })
  );

  const ST = { available: "Available", occupied: "Occupied", maintenance: "Maintenance", out: "Out of service", unknown: "Not reported" };
  const eff = (r) => (r.occupied === true || r.status === "occupied" ? "occupied" : r.status);
  let rooms = [];
  let filter = "all";
  let groupBy = "category";
  const nat = new Intl.Collator(undefined, { numeric: true });

  function renderRooms() {
    const counts = { all: rooms.length, available: 0, occupied: 0, maintenance: 0, out: 0, unknown: 0 };
    rooms.forEach((r) => counts[eff(r)]++);
    $$(".chip").forEach((c) => {
      const k = c.dataset.f;
      const b = c.querySelector("b");
      if (b) b.textContent = counts[k] || 0;
      c.setAttribute("aria-pressed", k === filter);
      if (k === "unknown") c.hidden = !counts.unknown;
    });
    const hasF = rooms.some((r) => r.floor !== null);
    if (!hasF) groupBy = "category";
    $$("[data-g]").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.g === groupBy);
      if (b.dataset.g === "floor") b.disabled = !hasF;
    });
    const shown = rooms.filter((r) => filter === "all" || eff(r) === filter).sort((a, b) => nat.compare(String(a.number), String(b.number)));
    const key = (r) => (groupBy === "floor" ? (r.floor == null ? "Floor not reported" : "Floor " + r.floor) : r.category || "Rooms");
    const groups = new Map();
    shown.forEach((r) => {
      const k = key(r);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    const host = $("#roomGroups");
    if (!host) return;
    host.replaceChildren();
    [...groups.keys()].forEach((k) => {
      const g = el("div", "grp");
      const h = el("h3");
      h.append(el("span", null, k), el("span", null, String(groups.get(k).length)));
      const ul = el("ul", "rooms-grid");
      groups.get(k).forEach((r) => {
        const s = eff(r);
        const li = el("li", "room");
        li.dataset.st = s;
        li.append(el("b", null, String(r.number)), el("small", null, ST[s] || s));
        ul.append(li);
      });
      g.append(h, ul);
      host.append(g);
    });
    if ($("#roomNote")) $("#roomNote").textContent = shown.length + " of " + rooms.length + " rooms";
  }

  async function loadRooms() {
    const r = $("#roomMap");
    setState(r, "loading");
    if ($("#roomTools")) $("#roomTools").hidden = true;
    try {
      const d = await request("rooms");
      rooms = ((d && d.rooms) || []).map(mapRoom);
      filter = "all";
      if (!rooms.length) {
        setState(r, "empty");
        return "ok";
      }
      if ($("#roomTools")) $("#roomTools").hidden = false;
      renderRooms();
      setState(r, "ready");
      return "ok";
    } catch (e) {
      if ($("#roomErrT")) $("#roomErrT").textContent = "Rooms unavailable";
      if ($("#roomErrP")) $("#roomErrP").textContent = explain(e);
      setState(r, "error");
      return e;
    }
  }

  $$(".chip").forEach((c) => c.addEventListener("click", () => { filter = c.dataset.f; renderRooms(); }));
  $$("[data-g]").forEach((b) => b.addEventListener("click", () => { groupBy = b.dataset.g; renderRooms(); }));

  let busy = false;
  async function loadAll() {
    if (busy) return;
    busy = true;
    setConn("connecting");
    try {
      await request("health").catch(() => null);
      await ensureSession();
      if (!staffUser) {
        setConn("disconnected", "Sign in required");
        clearDash();
        say("Sign in to load live reception data.");
        busy = false;
        showLogin();
        return;
      }
      if (staffUser.role === "kitchen") {
        setConn("connected");
        say("Kitchen role: reception metrics need receptionist or manager access.");
        clearDash();
        busy = false;
        return;
      }
      const res = await Promise.all([loadSummary(), loadMovements(), loadRooms()]);
      if (res.includes("ok")) setConn("connected");
      else setConn("disconnected", explain(res.find((x) => x && x.kind) || res[0]));
    } catch (e) {
      setConn("disconnected", explain(e));
      if (e.kind === "http" && e.status === 401) {
        staffUser = null;
        renderChrome();
        showLogin();
      }
    }
    busy = false;
  }

  $$("[data-retry]").forEach((b) => b.addEventListener("click", () => loadAll()));

  let by = "guest";
  $$("[data-by]").forEach((b) =>
    b.addEventListener("click", () => {
      by = b.dataset.by;
      $$("[data-by]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      if ($("#q"))
        $("#q").placeholder = ({ guest: "Guest name", ref: "Reservation reference", phone: "Phone number" })[by] || "Search";
    })
  );

  $("#searchForm") &&
    $("#searchForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = $("#q").value.trim();
      const out = $("#results");
      if (q.length < 2) return;
      if (!staffUser) return showLogin();
      out.classList.add("searched");
      setState(out, "empty");
      if ($("#resT")) $("#resT").textContent = "Searching…";
      try {
        if (by === "guest" || by === "phone") {
          if ($("#resMsg"))
            $("#resMsg").textContent =
              "Search by guest name or phone is not available on the API yet. Use booking reference.";
          setState(out, "error");
          return;
        }
        const data = await request("reservations", { params: { reference: q } });
        const list = mapMov(data);
        const body = $("#resRows");
        if (body) body.replaceChildren();
        if (!list.length) {
          if ($("#resT")) $("#resT").textContent = "No reservations found";
          if ($("#resP")) $("#resP").textContent = "Nothing matched “" + q + "”.";
          return;
        }
        list.forEach((x) => {
          const row = rowEl(x);
          if (row.lastChild) row.lastChild.remove();
          body && body.append(row);
        });
        setState(out, "ready");
      } catch (err) {
        if ($("#resMsg")) $("#resMsg").textContent = explain(err);
        setState(out, "error");
      }
    });

  const side = $("#side");
  const scrim = $("#scrim");
  const mb = $("#menuBtn");
  function drawer(open) {
    if (!side) return;
    side.classList.toggle("open", open);
    if (scrim) scrim.classList.toggle("on", open);
    if (mb) mb.setAttribute("aria-expanded", open);
  }
  mb && mb.addEventListener("click", () => drawer(!side.classList.contains("open")));
  scrim && scrim.addEventListener("click", () => drawer(false));

  const dlg = $("#dlg");
  const ACTIONS = {
    new: { t: "New reservation", d: "Walk-in or phone booking.", l: "Guest name", h: "Room and dates are chosen next." },
    checkin: { t: "Check in guest", d: "Confirm arrival and assign room.", l: "Reservation reference", h: "Found on the confirmation." },
    checkout: { t: "Check out guest", d: "Review stay and charges.", l: "Reference or room", h: "May need a manager to undo." }
  };
  $$("[data-action]").forEach((b) =>
    b.addEventListener("click", () => {
      if (!staffUser) return showLogin();
      const a = b.dataset.action;
      if (a === "find") {
        $("#q") && $("#q").focus();
        return;
      }
      const c = ACTIONS[a];
      if (!c || !dlg) return;
      if ($("#dlgT")) $("#dlgT").textContent = c.t;
      if ($("#dlgD")) $("#dlgD").textContent = c.d;
      if ($("#dlgL")) $("#dlgL").textContent = c.l;
      if ($("#dlgH")) $("#dlgH").textContent = c.h;
      if ($("#dlgRef")) $("#dlgRef").value = "";
      if ($("#dlgM")) $("#dlgM").textContent = "";
      dlg.showModal();
    })
  );
  $("#dlgGo") &&
    $("#dlgGo").addEventListener("click", () => {
      if (!$("#dlgRef") || !$("#dlgRef").value.trim()) {
        if ($("#dlgM")) $("#dlgM").textContent = "This field is required.";
        return;
      }
      if ($("#dlgM")) $("#dlgM").textContent = "This action is not available on this screen yet — nothing was changed.";
    });

  loadAll();
})();
