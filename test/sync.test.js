import test from "node:test";
import assert from "node:assert/strict";
import { Reactions, fetchList } from "../src/sync.js";

const settled = () => new Promise((done) => setTimeout(done, 5));
const answer = (status, body) => ({ ok: status < 300, status, json: async () => body });

function setup(post, state) {
  const sent = [], saved = new Set();
  let kept = state;
  const r = new Reactions(state, (id) => saved.has(id), (s) => { kept = JSON.parse(JSON.stringify(s)); }, async (_, o) => {
    sent.push(...JSON.parse(o.body).reactions);
    return post();
  });
  return { r, sent, saved, kept: () => kept };
}

test("sends a vote, a change of mind and taking it back", async () => {
  const { r, sent, kept } = setup(() => answer(200));
  for (const vote of [1, -1, -1]) { r.vote("a", vote); await settled(); }
  assert.deepEqual(sent.map((x) => x.vote), [1, -1, 0]);
  assert.deepEqual(kept().waiting, []);
});

test("keeps what it couldn't send, through a restart, and then sends the latest", async () => {
  const offline = setup(() => { throw new Error("offline"); });
  offline.r.vote("a", 1);
  await settled();
  assert.deepEqual(offline.kept().waiting, ["a"]);
  const online = setup(() => answer(200), offline.kept());
  await online.r.send();
  assert.deepEqual(online.sent, [{ id: "a", vote: 1, saved: false }]);
  assert.equal(online.r.device, offline.r.device);
  assert.deepEqual(online.kept().waiting, []);
});

test("sends again when something changed on the way", async () => {
  let first = true;
  const { r, sent } = setup(() => { if (first) { first = false; r.vote("a", -1); } return answer(200); });
  r.vote("a", 1);
  await settled();
  assert.deepEqual(sent.map((x) => x.vote), [1, -1]);
});

test("waits when the server is busy, and gives up on what it refuses", async () => {
  const busy = setup(() => answer(429));
  busy.r.vote("a", 1);
  await settled();
  assert.deepEqual(busy.kept().waiting, ["a"]);
  const refused = setup(() => answer(400));
  refused.r.vote("a", 1);
  await settled();
  assert.deepEqual(refused.kept().waiting, []);
});

test("takes a new list, and refuses a broken one", async () => {
  assert.equal(await fetchList(3, async () => answer(204)), null);
  assert.equal((await fetchList(3, async () => answer(200, { version: 4, captions: [{}] }))).version, 4);
  await assert.rejects(fetchList(3, async () => answer(200, { version: 4, captions: [] })));
  await assert.rejects(fetchList(3, async () => answer(500)));
});
