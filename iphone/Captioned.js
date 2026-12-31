// Captioned for iPhone: a Wikipedia picture with its accidentally profound caption, new every day.
// Needs the free app Scriptable, 1.8 or newer. How to add it: https://github.com/monke8555/Captioned#iphone

const VERSION = "1.2.0";
const AUTO_UPDATE = true; // change to false to keep this version
const UPDATE = "https://github.com/monke8555/Captioned/releases/latest/download/Captioned.js";
const SERVER = "https://captioned.omerhijazi.workers.dev";
const files = FileManager.local();
const folder = files.joinPath(files.documentsDirectory(), "captioned");
const pictures = files.joinPath(files.cacheDirectory(), "captioned");
for (const path of [folder, pictures]) if (!files.fileExists(path)) files.createDirectory(path, true);

const read = (name) => {
  const path = files.joinPath(folder, name);
  return files.fileExists(path) ? JSON.parse(files.readString(path)) : null;
};
const write = (name, data) => files.writeString(files.joinPath(folder, name), JSON.stringify(data));

const day = new Date().toDateString();
const state = {
  history: [], at: -1, far: -1, day, saved: [], votes: {}, waiting: [], device: UUID.string().toLowerCase(),
  ...read("state.json"),
};
const keep = () => write("state.json", state);
let list = await newestList();
const byId = new Map(list.captions.map((c) => [c.id, c]));

/** Asks for a new list every few hours. Offline, the last one is used. */
async function newestList() {
  const have = read("captions.json");
  if (have && Date.now() - (state.checked ?? 0) < 6 * 3600e3) return have;
  try {
    const request = new Request(`${SERVER}/captions?have=${have?.version ?? ""}`);
    request.timeoutInterval = 10;
    const text = await request.loadString();
    const status = request.response.statusCode;
    if (status !== 200 && status !== 204) throw new Error(`The server answered ${status}`);
    const newest = status === 200 ? JSON.parse(text) : have;
    if (!newest?.captions?.length) throw new Error("Not a caption list");
    if (newest !== have) write("captions.json", newest);
    state.checked = Date.now();
    return newest;
  } catch (e) {
    if (have) return have;
    throw e;
  }
}

// The same rules as Deck in src/captions.js: nothing repeats until everything has been shown.
function peek() {
  if (state.at + 1 >= state.history.length) {
    const seen = new Set(state.history);
    let left = [...byId.keys()].filter((id) => !seen.has(id));
    if (!left.length) {
      const last = state.history[state.at];
      state.history = last ? [last] : [];
      state.at = state.far = state.history.length - 1;
      left = [...byId.keys()].filter((id) => id !== last);
    }
    state.history.push(left[Math.floor(Math.random() * left.length)]);
  }
  return byId.get(state.history[state.at + 1]);
}
function next() { peek(); state.at++; state.far = Math.max(state.far, state.at); }

/** If captions have left the list, the place moves back with them. */
function findPlace() {
  const before = state.history, place = (i) => before.slice(0, i + 1).filter((id) => byId.has(id)).length - 1;
  state.history = before.filter((id) => byId.has(id));
  [state.at, state.far] = [place(state.at), Math.max(place(state.at), place(state.far))];
  if (state.at < 0) next();
}

/** Replaces this script with the newest release. The next run uses it. */
async function update() {
  if (!AUTO_UPDATE || Date.now() - (state.updated ?? 0) < 24 * 3600e3) return;
  try {
    const request = new Request(UPDATE);
    request.timeoutInterval = 10;
    const code = await request.loadString();
    if (request.response.statusCode !== 200) return;
    state.updated = Date.now();
    const version = code.match(/^const VERSION = "(\d+\.\d+\.\d+)";$/m)?.[1];
    // The last line shows that all of it arrived.
    if (!version || !code.trimEnd().endsWith("Script.complete();")) return;
    if (version.localeCompare(VERSION, "en", { numeric: true }) <= 0) return;
    const own = files.isFileStoredIniCloud(module.filename) ? FileManager.iCloud() : files;
    own.writeString(module.filename, code);
  } catch {} // offline: try again later
}

const isSaved = (id) => state.saved.some((c) => c.id === id);
const current = () => byId.get(state.history[state.at]);

function act(action, id) {
  if (action === "next") return next();
  if (action === "back") { if (state.at > 0) state.at--; return; }
  if (action === "here") { state.far = state.at; return; } // the next day carries on from this one
  if (action === "save") {
    const c = byId.get(id);
    if (isSaved(id)) state.saved = state.saved.filter((s) => s.id !== id);
    else if (c) state.saved.unshift(c);
  } else {
    // Pressing the same thumb again takes the vote back.
    const vote = action === "like" ? 1 : -1;
    if (state.votes[id] === vote) delete state.votes[id];
    else state.votes[id] = vote;
  }
  if (!state.waiting.includes(id)) state.waiting.push(id);
}

/** Sends likes, dislikes and saves. What can't be sent waits for next time. */
async function send() {
  const ids = state.waiting.slice(0, 40);
  if (!ids.length) return;
  try {
    const request = new Request(`${SERVER}/reactions`);
    request.method = "POST";
    request.timeoutInterval = 6;
    request.body = JSON.stringify({
      device: state.device,
      reactions: ids.map((id) => ({ id, vote: state.votes[id] ?? 0, saved: isSaved(id) })),
    });
    await request.loadString();
    if ([200, 400].includes(request.response.statusCode)) state.waiting = state.waiting.slice(ids.length);
  } catch {}
}

async function picture(c) {
  const path = files.joinPath(pictures, c.id);
  if (files.fileExists(path)) return files.readImage(path);
  try {
    const request = new Request(c.image_link);
    request.timeoutInterval = 10;
    const image = await request.loadImage();
    const kept = files.listContents(pictures);
    if (kept.length > 30) for (const name of kept) files.remove(files.joinPath(pictures, name));
    files.writeImage(path, image);
    return image;
  } catch { return null; }
}

const colour = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const INK = colour("#202122", "#eaecf0"), LINK = colour("#3366cc", "#88a3e8"), PAGE = colour("#f8f9fa", "#202122");

async function draw(size) {
  const c = current(), widget = new ListWidget();
  widget.backgroundColor = PAGE;
  widget.setPadding(12, 12, 10, 12);
  widget.refreshAfterDate = new Date(new Date().setHours(24, 0, 0, 0)); // the next caption is due at midnight

  const wide = size === "medium", small = size === "small";
  const all = widget.addStack();
  all.spacing = wide ? 12 : 6;
  if (!wide) all.layoutVertically();

  const frame = all.addStack();
  frame.url = c.article_link;
  if (!wide) frame.addSpacer();
  const image = await picture(c);
  if (image) frame.addImage(image).applyFittingContentMode();
  else text(frame, "The picture didn't load.", 13, INK);
  if (!wide) frame.addSpacer();

  const words = all.addStack();
  words.layoutVertically();
  words.spacing = 4;
  text(words, c.caption, small ? 11 : wide ? 13 : 15, INK).lineLimit = small ? 2 : wide ? 5 : 4;
  if (small) { widget.url = c.article_link; return widget; } // no room for buttons

  const title = words.addStack();
  title.centerAlignContent();
  const article = title.addStack();
  article.url = c.article_link;
  text(article, c.article, 12, LINK).lineLimit = 1;
  if (state.at < state.far) {
    title.addSpacer();
    const here = title.addStack();
    here.size = new Size(0, 26);
    here.centerAlignContent();
    text(here, "Continue from here", 12, LINK).lineLimit = 1;
    here.setAction("Continue from here", { id: `here:${c.id}` });
  }
  if (wide) words.addSpacer();

  const buttons = words.addStack();
  buttons.centerAlignContent();
  const button = (label, action, symbol, on) => {
    const area = buttons.addStack();
    area.size = new Size(wide ? 30 : 40, 32);
    area.centerAlignContent();
    const icon = area.addImage(SFSymbol.named(on ? `${symbol}.fill` : symbol).image);
    icon.imageSize = new Size(20, 20);
    icon.tintColor = on ? LINK : INK;
    if (action === "back" && state.at === 0) icon.imageOpacity = 0.35;
    area.setAction(label, { id: `${action}:${c.id}` });
  };
  button("Like", "like", "hand.thumbsup", state.votes[c.id] === 1);
  button("Dislike", "dislike", "hand.thumbsdown", state.votes[c.id] === -1);
  button(isSaved(c.id) ? "Remove from saved" : "Save for later", "save", "bookmark", isSaved(c.id));
  buttons.addSpacer();
  button("Previous caption", "back", "chevron.left");
  button("Next caption", "next", "chevron.right");
  return widget;
}

function text(stack, words, size, color) {
  const t = stack.addText(words);
  t.font = Font.systemFont(size);
  t.textColor = color;
  return t;
}

/** Running the script inside Scriptable lists the saved captions. */
async function showSaved() {
  const table = new UITable();
  table.showSeparators = true;
  const fill = async () => {
    table.removeAllRows();
    if (!state.saved.length) {
      const row = new UITableRow();
      row.addText("Nothing saved yet", "Press the bookmark on the widget to keep a caption here.");
      table.addRow(row);
    }
    for (const c of [...state.saved]) {
      const row = new UITableRow();
      row.height = 110;
      row.dismissOnSelect = false;
      row.onSelect = () => Safari.openInApp(c.article_link);
      const image = await picture(c);
      if (image) row.addImage(image).widthWeight = 30;
      row.addText(c.caption, c.article).widthWeight = 52;
      const remove = row.addButton("Remove");
      remove.widthWeight = 18;
      remove.onTap = async () => { act("save", c.id); keep(); await fill(); table.reload(); };
      table.addRow(row);
    }
  };
  await fill();
  await table.present();
}

findPlace();
if (config.runsInWidget) {
  const [action, id] = (args.widgetAction?.id ?? "").split(":");
  if (action === "here") act(action, id); // first, because a new day moves on from it
  // On a new day the widget moves on by itself, so a tap on Next shouldn't skip that caption.
  const isNewDay = state.day !== day && !["like", "dislike", "save"].includes(action);
  if (isNewDay) { state.day = day; state.at = state.far; next(); }
  if (action && !(isNewDay && action === "next")) act(action, id);
  keep();
  Script.setWidget(await draw(config.widgetFamily));
  await send();
  await picture(peek()); // so Next is instant
} else {
  await showSaved();
  await send();
}
await update();
keep();
Script.complete();
