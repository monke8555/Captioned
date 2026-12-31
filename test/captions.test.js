import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Deck, idFinder, parseCsv } from "../src/captions.js";

const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, caption: `c${i}`, image_link: `u${i}` }));

test("reads quotes, commas and line breaks in CSV", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""",1\n"two\nlines",2'), [
    { a: 'x, "y"', b: "1" }, { a: "two\nlines", b: "2" },
  ]);
});

test("every shipped caption is complete, unique and on Wikipedia", () => {
  const all = parseCsv(readFileSync(new URL("../src/captions.csv", import.meta.url), "utf8"));
  assert.equal(all.length, 1742);
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  for (const c of all) {
    assert.match(c.id, /^[0-9a-f]{8}$/);
    assert.ok(c.caption && c.article);
    assert.match(c.image_link, /^https:\/\/en\.wikipedia\.org\//);
    assert.match(c.article_link, /^https:\/\/en\.wikipedia\.org\//);
    assert.match(c.image_source_page, /^https:\/\/(en\.wikipedia|commons\.wikimedia)\.org\//);
  }
});

test("shows every caption once before repeating, and never twice in a row", () => {
  const deck = new Deck(list(50));
  const seen = [deck.current];
  for (let i = 1; i < 50; i++) seen.push(deck.next());
  assert.equal(new Set(seen).size, 50);
  assert.notEqual(deck.next(), seen[49]);
});

test("back and next retrace the same captions", () => {
  const deck = new Deck(list(20));
  const a = deck.current, b = deck.next(), c = deck.next();
  assert.equal(deck.back(), b);
  assert.equal(deck.back(), a);
  assert.equal(deck.canGoBack, false);
  assert.equal(deck.next(), b);
  assert.equal(deck.next(), c);
});

test("keeps the place after a restart, and moves on to an unseen caption on a new day", () => {
  const captions = list(20);
  const first = new Deck(captions);
  first.newDay(new Date(2027, 0, 1));
  const a = first.current, b = first.next();
  first.back();
  const again = new Deck(captions, JSON.parse(JSON.stringify(first)));
  assert.equal(again.current, a);
  assert.equal(again.newDay(new Date(2027, 0, 1)), false);
  assert.equal(again.newDay(new Date(2027, 0, 2)), true);
  assert.ok(![a, b].includes(again.current));
});

test("continuing from an earlier caption brings the skipped ones back, also after a restart", () => {
  const captions = list(20), deck = new Deck(captions);
  deck.newDay(new Date(2027, 0, 1));
  assert.equal(deck.isBehind, false);
  const skipped = deck.next();
  deck.next(); deck.back(); deck.back();
  assert.equal(deck.isBehind, true);
  deck.continueHere();
  assert.equal(deck.isBehind, false);
  const again = new Deck(captions, JSON.parse(JSON.stringify(deck)));
  again.newDay(new Date(2027, 0, 2));
  assert.equal(again.current, skipped);
});

test("survives captions being removed from the list", () => {
  const deck = new Deck(list(5));
  deck.next(); deck.next();
  const now = deck.current, state = JSON.parse(JSON.stringify(deck));
  const kept = list(5).filter((c) => c.id !== state.history[0]);
  assert.deepEqual(new Deck(kept, state).current, now);
});

test("keeps the place from before captions had ids", () => {
  const captions = list(20), deck = new Deck(captions);
  deck.next(); deck.next(); deck.back();
  const state = JSON.parse(JSON.stringify(deck)), byId = new Map(captions.map((c) => [c.id, c]));
  const old = { ...state, history: state.history.map((id) => `${byId.get(id).caption}|${byId.get(id).image_link}`) };
  assert.deepEqual({ ...old, history: old.history.map(idFinder(captions)) }, state);
});

test("a changed list keeps the place and the day, with edited text and new captions", () => {
  const deck = new Deck(list(5));
  deck.newDay(new Date(2027, 0, 1));
  deck.next();
  const { id } = deck.current, changed = list(8).map((c) => ({ ...c, caption: `${c.caption} edited` }));
  const updated = new Deck(changed, deck.toJSON());
  assert.equal(updated.current.id, id);
  assert.match(updated.current.caption, /edited$/);
  assert.equal(updated.newDay(new Date(2027, 0, 1)), false);
  const seen = new Set(deck.history);
  while (seen.size < 8) { const c = updated.next(); assert.ok(!seen.has(c.id) || deck.history.includes(c.id)); seen.add(c.id); }
});
