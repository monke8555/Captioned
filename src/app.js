import { Deck, idOf, parseCsv } from "./captions.js";

const { store, opener, window: win } = window.__TAURI__;
const $ = (id) => document.getElementById(id);
const openPage = (url) => opener.openUrl(url);

const captions = parseCsv(await (await fetch("captions.csv")).text());
// Saves itself to captioned.json in the app's data folder shortly after each change.
const disk = await store.load("captioned.json", { autoSave: 100, defaults: {} });
const deck = new Deck(captions, await disk.get("deck"));
// Saved captions are kept whole, so they outlive any change to the CSV. Newest first.
let saved = (await disk.get("saved")) ?? [];

const isSaved = (c) => saved.some((s) => idOf(s) === idOf(c));

function toggleSaved(c) {
  saved = isSaved(c) ? saved.filter((s) => idOf(s) !== idOf(c)) : [c, ...saved];
  disk.set("saved", saved);
}

function paintSave(button, c) {
  const on = isSaved(c);
  button.setAttribute("aria-pressed", on);
  button.title = on ? "Remove from saved" : "Save for later";
  button.setAttribute("aria-label", button.title);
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
  paintSave($("save"), c);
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
const save = () => { toggleSaved(deck.current); paintSave($("save"), deck.current); };

$("next").onclick = next;
$("back").onclick = back;
$("save").onclick = save;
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
  else if (e.key === "s" && !e.repeat) save();
});
addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("online", () => { if (!$("problem").hidden) loadPicture(); });

deck.newDay(new Date());
show();
setInterval(() => { if (deck.newDay(new Date())) show(); }, 60_000);
