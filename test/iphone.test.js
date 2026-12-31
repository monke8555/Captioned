// Runs the iPhone script with stand-ins for the parts of Scriptable it uses.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const code = readFileSync(new URL("../iphone/Captioned.js", import.meta.url), "utf8");
const Script = Object.getPrototypeOf(async () => {}).constructor;
const captions = Array.from({ length: 6 }, (_, i) => ({
  id: `0000000${i}`, caption: `c${i}`, article: `a${i}`, article_link: `l${i}`, image_link: `u${i}`,
}));

/** Accepts any property or call, and notes the texts and actions that were added. */
function element(seen) {
  return new Proxy({}, {
    set: () => true,
    get: (_, name) => name === "then" ? undefined : (...args) => {
      if (name === "addText") seen.texts.push(args[0]);
      if (name === "setAction") seen.actions.push(args[1].id);
      return element(seen);
    },
  });
}

function phone() {
  const disk = new Map(), sent = [];
  const p = { release: null, disk, sent, list: { version: 1, captions }, online: true, day: 1 };
  p.state = () => JSON.parse(disk.get("docs/captioned/state.json"));
  p.run = async (action, size = "large") => {
    const seen = { texts: [], actions: [] };
    class Request {
      constructor(url) { this.url = url; }
      async loadString() {
        if (!p.online) throw new Error("offline");
        this.response = { statusCode: 200 };
        if (this.url.endsWith("Captioned.js")) { if (!p.release) this.response.statusCode = 404; return p.release ?? ""; }
        if (this.method === "POST") { sent.push(...JSON.parse(this.body).reactions); return "{}"; }
        if (this.url.endsWith(`have=${p.list.version}`)) { this.response.statusCode = 204; return ""; }
        return JSON.stringify(p.list);
      }
      async loadImage() { if (!p.online) throw new Error("offline"); return "image"; }
    }
    class Clock extends Date { constructor(...a) { super(...(a.length ? a : [new Date(2027, 0, p.day, 12)])); } static now() { return +new Clock(); } }
    const files = {
      joinPath: (a, b) => `${a}/${b}`, documentsDirectory: () => "docs", cacheDirectory: () => "cache",
      fileExists: (f) => disk.has(f), createDirectory: (f) => disk.set(f, ""), readString: (f) => disk.get(f),
      writeString: (f, s) => disk.set(f, s), readImage: (f) => disk.get(f), writeImage: (f, i) => disk.set(f, i),
      isFileStoredIniCloud: () => false, listContents: () => [], remove: (f) => disk.delete(f),
    };
    const Any = class { constructor() { return element(seen); } };
    const Colour = class {}; Colour.dynamic = () => 0;
    const scope = {
      FileManager: { local: () => files }, UUID: { string: () => "11111111-2222-3333-4444-555555555555" }, Request, Date: Clock,
      Color: Colour, ListWidget: Any, Size: class {}, Font: { systemFont: () => 0 }, SFSymbol: { named: () => ({ image: 0 }) },
      config: { runsInWidget: true, widgetFamily: size }, module: { filename: "docs/Captioned.js" }, args: { widgetAction: action ? { id: action } : null },
      Script: { setWidget() {}, complete() {} },
    };
    await new Script(...Object.keys(scope), code)(...Object.values(scope));
    return { caption: seen.texts[0], actions: seen.actions };
  };
  p.tap = async (name) => p.run((await p.run()).actions.find((a) => a.startsWith(name)));
  return p;
}

test("shows a caption with five buttons, and the same one again later", async () => {
  const p = phone(), first = await p.run();
  assert.match(first.caption, /^c\d$/);
  assert.deepEqual(first.actions.map((a) => a.split(":")[0]), ["like", "dislike", "save", "back", "next"]);
  assert.equal((await p.run()).caption, first.caption);
  assert.equal((await p.run(null, "small")).caption, first.caption);
});

test("next, back and the next day never repeat", async () => {
  const p = phone(), a = (await p.run()).caption, b = (await p.tap("next")).caption;
  assert.equal((await p.tap("back")).caption, a);
  p.day = 2;
  const c = (await p.run()).caption;
  assert.equal(new Set([a, b, c]).size, 3);
  assert.equal((await p.run()).caption, c);
});

test("continuing from an earlier caption brings the skipped one back", async () => {
  const p = phone();
  await p.run();
  const skipped = (await p.tap("next")).caption;
  const behind = await p.tap("back");
  const button = behind.actions.find((a) => a.startsWith("here"));
  assert.ok(button);
  p.day = 2; // tapped after midnight, before the widget moved on
  const moved = await p.run(button);
  assert.equal(moved.caption, skipped);
  assert.ok(!moved.actions.some((a) => a.startsWith("here")));
});

test("sends likes and saves, also after being offline", async () => {
  const p = phone();
  await p.tap("like");
  p.online = false;
  await p.tap("save");
  assert.equal(p.state().waiting.length, 1);
  p.online = true;
  await p.run();
  const id = p.sent[0].id;
  assert.deepEqual(p.sent, [{ id, vote: 1, saved: false }, { id, vote: 1, saved: true }]);
  assert.equal(p.state().waiting.length, 0);
});

test("a changed list keeps the place", async () => {
  const p = phone();
  await p.run();
  const now = (await p.tap("next")).caption, first = p.state().history[0];
  p.list = { version: 2, captions: captions.filter((c) => c.id !== first).map((c) => ({ ...c, caption: `${c.caption}!` })) };
  p.day = 1.5;
  const s = p.state(); s.checked = 0; p.disk.set("docs/captioned/state.json", JSON.stringify(s));
  assert.equal((await p.run()).caption, `${now}!`);
});

test("updates itself to a newer release only, and only when all of it arrived", async () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(code.includes(`const VERSION = "${version}";`), "the script has the same version as the app");
  const release = (v) => code.replace(`"${version}"`, `"${v}"`);
  for (const [text, taken] of [[release("99.0.0"), true], [code, false], [release("0.9.0"), false], [release("99.0.0").slice(0, 9000), false], ["Not found", false], [null, false]]) {
    const p = phone();
    p.release = text;
    await p.run();
    assert.equal(p.disk.get("docs/Captioned.js"), taken ? text : undefined);
  }
});
