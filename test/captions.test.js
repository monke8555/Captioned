import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Deck, idOf, parseCsv } from "../src/captions.js";

const list = (n) => Array.from({ length: n }, (_, i) => ({ caption: `c${i}`, image_link: `u${i}` }));

test("reads quotes, commas and line breaks in CSV", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""",1\n"two\nlines",2'), [
    { a: 'x, "y"', b: "1" }, { a: "two\nlines", b: "2" },
  ]);
});

test("every shipped caption is complete, unique and on Wikipedia", () => {
  const all = parseCsv(readFileSync(new URL("../src/captions.csv", import.meta.url), "utf8"));
  assert.equal(all.length, 1742);
  assert.equal(new Set(all.map(idOf)).size, all.length);
  for (const c of all) {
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

test("survives captions being removed from the list", () => {
  const deck = new Deck(list(5));
  deck.next(); deck.next();
  const now = deck.current, state = JSON.parse(JSON.stringify(deck));
  const kept = list(5).filter((c) => idOf(c) !== state.history[0]);
  assert.deepEqual(new Deck(kept, state).current, now);
});
