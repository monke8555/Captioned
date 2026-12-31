import dashboard from "./dashboard.html";

const TYPES = ["caption", "interesting fact", "space", "painting", "original pick"];
const FIELDS = ["caption", "type", "article", "article_link", "image_link", "image_source_page"];
const PUBLIC = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers });
const visitor = (request) => request.headers.get("cf-connecting-ip") ?? "local";

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (request.method === "OPTIONS") return new Response(null, { headers: PUBLIC });
    if (route === "GET /captions") return sendCaptions(env, Number(searchParams.get("have")));
    if (route === "POST /reactions") return saveReactions(request, env);

    // Everything else is the dashboard.
    const refused = await checkLogin(request, env);
    if (refused) return refused;
    if (route === "GET /") {
      return new Response(dashboard, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy":
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; " +
            "img-src https://en.wikipedia.org https://*.wikimedia.org; frame-ancestors 'none'; form-action 'none'",
          "cache-control": "no-store",
        },
      });
    }
    if (route === "GET /admin/captions") return listCaptions(env);
    if (request.method === "PUT" && pathname.startsWith("/admin/captions/")) {
      return saveCaption(request, env, pathname.slice("/admin/captions/".length));
    }
    if (route === "POST /admin/captions") return saveCaption(request, env, null);
    return new Response("Not found", { status: 404 });
  },
};

/** The list for the apps, or an empty 204 when they already have the latest. */
async function sendCaptions(env, have) {
  const { version } = await env.DB.prepare("SELECT version FROM list").first();
  if (have === version) return new Response(null, { status: 204, headers: PUBLIC });
  const { captions } = await env.DB.prepare(
    `SELECT json_group_array(json_object('id', id, ${FIELDS.map((f) => `'${f}', ${f}`)})) AS captions
     FROM captions WHERE hidden = 0`,
  ).first();
  return new Response(`{"version":${version},"captions":${captions}}`, {
    headers: { ...PUBLIC, "content-type": "application/json" },
  });
}

/** Each reaction replaces the install's earlier one for that caption, so sending twice is harmless. */
async function saveReactions(request, env) {
  const { success } = await env.REACTION_LIMIT.limit({ key: visitor(request) });
  if (!success) return json({ error: "Too many requests" }, 429, PUBLIC);

  const body = await request.json().catch(() => null);
  const valid = /^[0-9a-f-]{36}$/.test(body?.device) && Array.isArray(body.reactions) &&
    body.reactions.length > 0 && body.reactions.length <= 40 &&
    body.reactions.every((r) => /^[0-9a-f]{8}$/.test(r?.id) && [1, 0, -1].includes(r.vote) && typeof r.saved === "boolean");
  if (!valid) return json({ error: "Not a valid reaction" }, 400, PUBLIC);

  await env.DB.batch(body.reactions.map(({ id, vote, saved }) =>
    vote || saved
      ? env.DB.prepare(
          `INSERT INTO reactions (caption_id, device, vote, saved) SELECT id, ?2, ?3, ?4 FROM captions WHERE id = ?1
           ON CONFLICT DO UPDATE SET vote = excluded.vote, saved = excluded.saved, changed = CURRENT_TIMESTAMP`,
        ).bind(id, body.device, vote, Number(saved))
      : env.DB.prepare("DELETE FROM reactions WHERE caption_id = ?1 AND device = ?2").bind(id, body.device),
  ));
  return json({ ok: true }, 200, PUBLIC);
}

async function listCaptions(env) {
  const { results } = await env.DB.prepare(
    `SELECT c.*, IFNULL(r.likes, 0) AS likes, IFNULL(r.dislikes, 0) AS dislikes, IFNULL(r.saves, 0) AS saves
     FROM captions c LEFT JOIN (
       SELECT caption_id, SUM(vote = 1) AS likes, SUM(vote = -1) AS dislikes, SUM(saved) AS saves
       FROM reactions GROUP BY caption_id
     ) r ON r.caption_id = c.id`,
  ).all();
  return json(results, 200, { "cache-control": "no-store" });
}

/** Changes a caption, or adds one when there is no id. A caption keeps its id and counts for good. */
async function saveCaption(request, env, id) {
  const c = await request.json().catch(() => null);
  const problem = check(c);
  if (problem) return json({ error: problem }, 400);

  const values = FIELDS.map((f) => c[f].trim());
  const adding = id === null;
  id ??= crypto.randomUUID().slice(0, 8);
  const save = adding
    ? env.DB.prepare(`INSERT INTO captions (${FIELDS}, hidden, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    : env.DB.prepare(`UPDATE captions SET ${FIELDS.map((f) => `${f} = ?`)}, hidden = ? WHERE id = ?`);
  const [saved] = await env.DB.batch([
    save.bind(...values, Number(c.hidden), id),
    env.DB.prepare("UPDATE list SET version = version + 1"),
  ]);
  return saved.meta.changes ? json({ id }) : json({ error: "That caption doesn't exist" }, 404);
}

function check(c) {
  if (!c || FIELDS.some((f) => typeof c[f] !== "string" || !c[f].trim())) return "Fill in every field";
  if (typeof c.hidden !== "boolean") return "Say whether it is hidden";
  if (!TYPES.includes(c.type)) return "Pick one of the types";
  if (c.caption.length > 500) return "The caption is too long";
  // The apps refuse to open or load anything else.
  if (!c.article_link.startsWith("https://en.wikipedia.org/wiki/")) return "The article must be on en.wikipedia.org";
  if (!c.image_link.startsWith("https://en.wikipedia.org/wiki/Special:FilePath/")) return "The picture must be on Wikipedia";
  if (!/^https:\/\/(en\.wikipedia|commons\.wikimedia)\.org\/wiki\//.test(c.image_source_page)) {
    return "The picture page must be on Wikipedia or Wikimedia Commons";
  }
  return null;
}

/** Returns a refusal, or nothing when the password is right. The username can be anything. */
async function checkLogin(request, env) {
  if (!env.ADMIN_PASSWORD) return new Response("Set ADMIN_PASSWORD to turn on the dashboard.", { status: 503 });
  // Browsers attach the password by themselves, so changes must come from the dashboard's own page.
  if (request.method !== "GET" && request.headers.get("origin") !== new URL(request.url).origin) {
    return new Response("Forbidden", { status: 403 });
  }
  const given = request.headers.get("authorization");
  if (given && await matches(given, env.ADMIN_PASSWORD)) return null;
  if (given && !(await env.LOGIN_LIMIT.limit({ key: visitor(request) })).success) {
    return new Response("Too many tries. Wait a minute.", { status: 429 });
  }
  return new Response("Enter the dashboard password.", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="Captioned dashboard", charset="UTF-8"' },
  });
}

async function matches(header, password) {
  let given = "";
  try {
    const bytes = Uint8Array.from(atob(header.replace(/^Basic /i, "")), (ch) => ch.charCodeAt(0));
    given = new TextDecoder().decode(bytes).replace(/^[^:]*:/, "");
  } catch {}
  const hash = (s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a, b] = await Promise.all([hash(given), hash(password)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
