// Runs against a local server: npm run dev, with ADMIN_PASSWORD=local-test-only in .dev.vars.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const LOGIN = { authorization: `Basic ${btoa("me:local-test-only")}`, origin: BASE };
const get = async (path, headers) => fetch(BASE + path, { headers });
const send = (method, path, body, headers) => fetch(BASE + path, { method, headers, body: JSON.stringify(body) });
const react = (device, ...reactions) => send("POST", "/reactions", { device, reactions });
const list = async () => (await (await get("/captions")).json());
const counts = async (id) => {
  const { likes, dislikes, saves } = (await (await get("/admin/captions", LOGIN)).json()).find((c) => c.id === id);
  return [likes, dislikes, saves];
};

test("apps get the list once, then nothing until it changes", async () => {
  const { version, captions } = await list();
  assert.ok(captions.length > 1700);
  assert.deepEqual(Object.keys(captions[0]), ["id", "caption", "type", "article", "article_link", "image_link", "image_source_page"]);
  assert.equal((await get(`/captions?have=${version}`)).status, 204);
  assert.equal((await get("/captions")).headers.get("access-control-allow-origin"), "*");
});

test("counts each install once and follows changes of mind", async () => {
  const { id } = (await list()).captions[5], [a, b] = [randomUUID(), randomUUID()], [likes, dislikes, saves] = await counts(id);
  await react(a, { id, vote: 1, saved: true });
  await react(a, { id, vote: 1, saved: true });
  await react(b, { id, vote: -1, saved: false });
  assert.deepEqual(await counts(id), [likes + 1, dislikes + 1, saves + 1]);
  await react(a, { id, vote: -1, saved: true });
  assert.deepEqual(await counts(id), [likes, dislikes + 2, saves + 1]);
  await react(a, { id, vote: 0, saved: false });
  await react(b, { id, vote: 0, saved: false });
  assert.deepEqual(await counts(id), [likes, dislikes, saves]);
});

test("refuses bad reactions and ignores unknown captions", async () => {
  const { id } = (await list()).captions[0], device = randomUUID();
  for (const body of [null, {}, { device: "x", reactions: [{ id, vote: 1, saved: false }] }, { device, reactions: [] },
    { device, reactions: [{ id, vote: 9, saved: false }] }, { device, reactions: [{ id: "' OR 1", vote: 1, saved: false }] }]) {
    assert.equal((await send("POST", "/reactions", body)).status, 400);
  }
  assert.equal((await react(device, { id: "00000000", vote: 1, saved: false })).status, 200);
});

test("the dashboard needs the password, and changes only come from its own page", async () => {
  for (const path of ["/", "/admin/captions", "/anything"]) assert.equal((await get(path)).status, 401);
  assert.equal((await get("/", { authorization: `Basic ${btoa("me:wrong")}` })).status, 401);
  assert.equal((await get("/", LOGIN)).status, 200);
  assert.equal((await send("POST", "/admin/captions", {}, { ...LOGIN, origin: "https://evil.example" })).status, 403);
});

test("editing keeps the id, hiding removes it from the apps, and both reach them", async () => {
  const before = await list(), { id, ...c } = before.captions[9];
  const put = (change) => send("PUT", `/admin/captions/${id}`, { ...c, hidden: false, ...change }, LOGIN);
  assert.equal((await put({ caption: 'It\'s "new"' })).status, 200);
  const after = await list();
  assert.ok(after.version > before.version);
  assert.equal(after.captions.find((x) => x.id === id).caption, 'It\'s "new"');
  await put({ hidden: true });
  assert.equal((await list()).captions.some((x) => x.id === id), false);
  await put({});
  assert.deepEqual((await list()).captions.find((x) => x.id === id), { id, ...c });
  assert.equal((await put({ image_link: "https://evil.example/x.png" })).status, 400);
  assert.equal((await put({ caption: " " })).status, 400);
  assert.equal((await send("PUT", "/admin/captions/ffffffff", { ...c, hidden: false }, LOGIN)).status, 404);
});
