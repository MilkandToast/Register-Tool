// A small stand-in for Supabase, used only to record the walkthrough videos.
// It answers the handful of auth, database, storage and function calls that
// the sign-up, log-in and sign screens make, with made-up people. Nothing
// here talks to the real database.
//
//   node walkthroughs/mock-supabase.mjs        (listens on port 54329)
//
// The recorder drives the "behind the scenes" steps (an admin approving a
// learner, a facilitator opening the register) through /__mock/* calls.

import { createServer } from "node:http";
import { randomUUID, createHmac } from "node:crypto";

const PORT = Number(process.env.MOCK_PORT ?? 54329);
const SECRET = "walkthrough-only";
const PRIVACY_VERSION = process.env.PRIVACY_VERSION ?? "";

const REGIONS = [
  { id: "r-gp", name: "Gauteng", sort_order: 1, active: true },
  { id: "r-fs", name: "Free State", sort_order: 2, active: true },
  { id: "r-wc", name: "Western Cape", sort_order: 3, active: true },
  { id: "r-kzn", name: "KZN", sort_order: 4, active: true },
  { id: "r-ec", name: "Eastern Cape", sort_order: 5, active: true },
];
const CLASSES = [
  { id: "c-sys", code: "SYS", name: "System Support" },
  { id: "c-tech", code: "TECH", name: "Technical Support" },
];
// Interns on the roster are approved the moment they sign up (email and MAN number must both match).
const ROSTER = [{ email: "thandi.mokoena@tcmacademy.co.za", employee_number: "TM482" }];

let users, profiles, roles, memberships, sessions, entries, internDays;
function reset() {
  users = new Map(); // id -> { id, email, password }
  profiles = new Map();
  roles = [];
  memberships = [];
  sessions = [];
  entries = [];
  internDays = [];
}
reset();

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

function jwt(user) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", aal: "aal1", iat: now, exp: now + 3600 * 8 });
  const sig = createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

function authUser(user) {
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email" },
    user_metadata: user.meta ?? {},
    created_at: user.created_at,
  };
}

function session(user) {
  return {
    access_token: jwt(user),
    token_type: "bearer",
    expires_in: 3600 * 8,
    expires_at: Math.floor(Date.now() / 1000) + 3600 * 8,
    refresh_token: `refresh-${user.id}`,
    user: authUser(user),
  };
}

function userFromRequest(req) {
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const { sub } = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return users.get(sub) ?? null;
  } catch {
    return null;
  }
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const type = req.headers["content-type"] ?? "";
  if (type.includes("json")) return raw.length ? JSON.parse(raw.toString()) : {};
  return raw;
}

// "eq.abc" -> "abc"
const eq = (q, key) => q.get(key)?.replace(/^eq\./, "");

function signUp(body) {
  const email = String(body.email).toLowerCase();
  if ([...users.values()].some((u) => u.email === email)) {
    return [422, { code: 422, error_code: "user_already_exists", msg: "User already registered" }];
  }
  const meta = body.data ?? {};
  const user = { id: randomUUID(), email, password: body.password, meta, created_at: new Date().toISOString() };
  users.set(user.id, user);
  const intern = meta.participant_type === "intern";
  const onRoster = intern && ROSTER.some((r) => r.email === email && r.employee_number === meta.employee_number);
  profiles.set(user.id, {
    id: user.id,
    first_name: meta.first_name,
    surname: meta.surname,
    employee_number: meta.employee_number ?? null,
    cellphone: meta.cellphone ?? null,
    email,
    status: onRoster ? "active" : "pending",
    created_at: user.created_at,
    privacy_version: meta.privacy_version ?? PRIVACY_VERSION,
    privacy_accepted_at: user.created_at,
    must_change_password: false,
    participant_type: intern ? "intern" : "student",
    region_id: meta.region_id ?? null,
    work_location: meta.work_location ?? null,
    department: meta.department ?? null,
    mentor_name: meta.mentor_name ?? null,
    programme_id: null,
  });
  if (!intern) roles.push({ user_id: user.id, role: "student" });
  return [200, session(user)];
}

function table(name, q, user) {
  const uid = user?.id;
  switch (name) {
    case "regions":
      return REGIONS;
    case "profiles": {
      const p = profiles.get(eq(q, "id"));
      return p && p.id === uid ? [p] : [];
    }
    case "user_roles":
      return roles.filter((r) => r.user_id === uid && r.user_id === eq(q, "user_id")).map((r) => ({ role: r.role }));
    case "class_memberships":
      return memberships
        .filter((m) => m.student_id === uid)
        .map((m) => ({ class_id: m.class_id, classes: CLASSES.find((c) => c.id === m.class_id) }));
    case "attendance_sessions":
      return sessions.filter((s) => s.class_id === eq(q, "class_id") && (!q.get("status") || s.status === eq(q, "status")));
    case "attendance_entries":
      return entries
        .filter((e) => e.student_id === uid)
        .map((e) => {
          const s = sessions.find((x) => x.id === e.session_id);
          return { ...e, attendance_sessions: { session_date: s.session_date, label: s.label } };
        });
    case "intern_days":
      return internDays.filter((d) => d.intern_id === uid).map((d) => ({ day: d.day }));
    default:
      return [];
  }
}

function rpc(name, body, user) {
  const profile = user && profiles.get(user.id);
  if (name === "sign_attendance") {
    const s = sessions.find((x) => x.id === body.p_session_id && x.status === "open");
    if (!s) return { ok: false, code: "closed", message: "This register is closed." };
    if (body.p_code !== s.code) return { ok: false, code: "wrong_code", message: "That code is not right. Check the code on the screen and try again." };
    const now = new Date().toISOString();
    entries.push({
      id: randomUUID(),
      session_id: s.id,
      class_id: s.class_id,
      student_id: user.id,
      status: "signed",
      signed_at: now,
      is_late: false,
      first_name_snapshot: profile.first_name,
      surname_snapshot: profile.surname,
      employee_number_snapshot: profile.employee_number,
      signature_path: `${s.id}/${user.id}.png`,
      location_check_id: null,
      created_via: "student",
      created_at: now,
    });
    const cls = CLASSES.find((c) => c.id === s.class_id);
    return { ok: true, class: cls.name, session_date: s.session_date, signed_at: now, is_late: false };
  }
  if (name === "sign_intern_day") {
    if (internDays.some((d) => d.intern_id === user.id && d.day === today())) return { ok: false, code: "already_signed" };
    internDays.push({ intern_id: user.id, day: today(), signed_at: new Date().toISOString() });
    return { ok: true, day: today() };
  }
  return { ok: false, message: `Unknown function ${name}` };
}

async function control(path, body) {
  if (path === "/__mock/reset") reset();
  else if (path === "/__mock/approve") {
    const user = [...users.values()].find((u) => u.email === body.email.toLowerCase());
    const p = user && profiles.get(user.id);
    if (!p) return [404, { error: "no such user" }];
    p.status = "active";
    const cls = CLASSES.find((c) => c.code === (body.classCode ?? "SYS"));
    memberships.push({ student_id: user.id, class_id: cls.id });
  } else if (path === "/__mock/open-register") {
    const cls = CLASSES.find((c) => c.code === (body.classCode ?? "SYS"));
    sessions.push({
      id: randomUUID(),
      class_id: cls.id,
      session_date: today(),
      label: null,
      starts_at: null,
      grace_minutes: 15,
      status: "open",
      opened_by: "facilitator",
      opened_at: new Date().toISOString(),
      closed_by: null,
      closed_at: null,
      code: body.code ?? "4729",
    });
  } else return [404, { error: "unknown control" }];
  return [200, { ok: true }];
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Expose-Headers", "Content-Range");
  if (req.method === "OPTIONS") return send(res, 204);

  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  try {
    const body = req.method === "GET" || req.method === "HEAD" ? {} : await readBody(req);
    if (path.startsWith("/__mock/")) {
      const [status, out] = await control(path, body);
      return send(res, status, out);
    }
    if (path === "/auth/v1/signup") {
      const [status, out] = signUp(body);
      return send(res, status, out);
    }
    if (path === "/auth/v1/token") {
      const grant = url.searchParams.get("grant_type");
      let user;
      if (grant === "password") {
        user = [...users.values()].find((u) => u.email === String(body.email).toLowerCase() && u.password === body.password);
      } else if (grant === "refresh_token") {
        user = users.get(String(body.refresh_token).replace(/^refresh-/, ""));
      }
      if (!user) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      return send(res, 200, session(user));
    }
    if (path === "/auth/v1/user") {
      const user = userFromRequest(req);
      return user ? send(res, 200, authUser(user)) : send(res, 401, { code: 401, msg: "invalid JWT" });
    }
    if (path === "/auth/v1/logout") return send(res, 204);
    if (path.startsWith("/rest/v1/rpc/")) {
      return send(res, 200, rpc(path.slice("/rest/v1/rpc/".length), body, userFromRequest(req)));
    }
    if (path.startsWith("/rest/v1/")) {
      const rows = table(path.slice("/rest/v1/".length), url.searchParams, userFromRequest(req));
      res.setHeader("Content-Range", `0-${Math.max(rows.length - 1, 0)}/${rows.length}`);
      return send(res, 200, rows);
    }
    if (path.startsWith("/storage/v1/object/")) {
      const key = path.slice("/storage/v1/object/".length);
      return send(res, 200, { Key: key, Id: randomUUID() });
    }
    return send(res, 404, { error: `not mocked: ${req.method} ${path}` });
  } catch (e) {
    return send(res, 500, { error: String(e) });
  }
});

// Live updates (realtime) are not part of the walkthrough: refuse the socket quietly.
server.on("upgrade", (_req, socket) => socket.destroy());

server.listen(PORT, "127.0.0.1", () => console.log(`stand-in Supabase on http://127.0.0.1:${PORT}`));
