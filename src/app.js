import { Deck, idFinder, parseCsv } from "./captions.js";
import { Reactions, fetchList } from "./sync.js";

const { store, opener, window: win } = window.__TAURI__;
const $ = (id) => document.getElementById(id);
const openPage = (url) => opener.openUrl(url);

const shipped = parseCsv(await (await fetch("captions.csv")).text());
// Saves itself to captioned.json in the app's data folder shortly after each change.
const disk = await store.load("captioned.json", { autoSave: 100, defaults: {} });
// The newest list from the server. Until there is one, the captions that came with the app are used.
const listDisk = await store.load("captions.json", { autoSave: 100, defaults: {} });
let list = await listDisk.get("list");

const findId = idFinder(shipped);
const place = await disk.get("deck");
if (place) place.history = place.history.map(findId);
let deck = new Deck(list?.captions ?? shipped, place);
// Saved captions are kept whole, so they outlive any change to the list. Newest first.
let saved = ((await disk.get("saved")) ?? []).map((c) => ({ ...c, id: c.id ?? findId(`${c.caption}|${c.image_link}`) }));

const isSaved = (id) => saved.some((s) => s.id === id);
const reactions = new Reactions(await disk.get("reactions"), isSaved, (state) => disk.set("reactions", state));

function toggleSaved(c) {
  saved = isSaved(c.id) ? saved.filter((s) => s.id !== c.id) : [c, ...saved];
  disk.set("saved", saved);
  reactions.changed(c.id);
}

function paintSave(button, c) {
  const on = isSaved(c.id);
  button.setAttribute("aria-pressed", on);
  button.title = on ? "Remove from saved" : "Save for later";
  button.setAttribute("aria-label", button.title);
}

function paintVotes() {
  const vote = reactions.voteOf(deck.current.id);
  $("like").setAttribute("aria-pressed", vote === 1);
  $("dislike").setAttribute("aria-pressed", vote === -1);
}

function loadPicture() {
  $("problem").hidden = true;
  $("image").classList.add("loading");
  $("image").src = "";
  $("image").src = deck.current.image_link;
}

function show() {
  const c = deck.current;
  $("caption").textContent = c.caption;
  $("caption").scrollTop = 0;
  $("image").alt = c.caption;
  $("article").textContent = c.article;
  $("back").disabled = !deck.canGoBack;
  $("here").hidden = !deck.isBehind;
  paintSave($("save"), c);
  paintVotes();
  loadPicture();
  disk.set("deck", deck.toJSON());
}

$("image").onload = () => {
  $("image").classList.remove("loading");
  new Image().src = deck.peek().image_link; // so Next is instant
};
$("image").onerror = () => {
  if ($("image").getAttribute("src")) $("problem").hidden = false;
};

const next = () => { deck.next(); show(); };
const back = () => { if (deck.canGoBack) { deck.back(); show(); } };
const here = () => { deck.continueHere(); $("here").hidden = true; disk.set("deck", deck.toJSON()); };
const save = () => { toggleSaved(deck.current); paintSave($("save"), deck.current); };
const vote = (v) => { reactions.vote(deck.current.id, v); paintVotes(); };

$("next").onclick = next;
$("back").onclick = back;
$("here").onclick = here;
$("save").onclick = save;
$("like").onclick = () => vote(1);
$("dislike").onclick = () => vote(-1);
$("retry").onclick = loadPicture;
$("article").onclick = () => openPage(deck.current.article_link);
$("hide").onclick = () => win.getCurrentWindow().hide();

function openSaved() {
  $("list").replaceChildren(...saved.map((c) => {
    const item = $("saved-item").content.cloneNode(true);
    const [article, button] = item.querySelectorAll("button");
    item.querySelector("img").src = c.image_link;
    item.querySelector("img").alt = c.caption;
    item.querySelector("figcaption").textContent = c.caption;
    article.textContent = c.article;
    article.onclick = () => openPage(c.article_link);
    // A removed caption stays in view until the list closes, so a slip is easy to undo.
    button.onclick = () => { toggleSaved(c); paintSave(button, c); };
    paintSave(button, c);
    return item;
  }));
  if (!saved.length) {
    const empty = document.createElement("p");
    empty.textContent = "Nothing saved yet. Press the bookmark under a caption to keep it here.";
    $("list").append(empty);
  }
  $("card").hidden = true;
  $("saved").hidden = false;
  $("close-saved").focus({ focusVisible: false });
}

function closeSaved() {
  $("saved").hidden = true;
  $("card").hidden = false;
  paintSave($("save"), deck.current);
}

$("open-saved").onclick = openSaved;
$("close-saved").onclick = closeSaved;

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$("saved").hidden) { if (e.key === "Escape") closeSaved(); return; }
  if (e.key === "ArrowRight") next();
  else if (e.key === "ArrowLeft") back();
  else if (e.repeat) return;
  else if (e.key === "c") here();
  else if (e.key === "s") save();
  else if (e.key === "l") vote(1);
  else if (e.key === "d") vote(-1);
});
addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("online", () => { if (!$("problem").hidden) loadPicture(); sync(); });

/** Sends what is waiting and picks up changes to the captions, without losing the place. */
async function sync() {
  reactions.send();
  const newest = await fetchList(list?.version).catch(() => null); // offline: try again later
  if (!newest) return;
  list = newest;
  listDisk.set("list", list);
  const before = JSON.stringify(deck.current);
  deck = new Deck(list.captions, deck.toJSON());
  if (JSON.stringify(deck.current) !== before) show();
}

deck.newDay(new Date());
show();
setInterval(() => { if (deck.newDay(new Date())) show(); }, 60_000);
sync();
setInterval(sync, 6 * 60 * 60_000);
