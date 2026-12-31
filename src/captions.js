/** Parses CSV text into one object per row, keyed by the header. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body
    .filter((r) => r.length === head.length)
    .map((r) => Object.fromEntries(head.map((name, i) => [name, r[i]])));
}

/** Until 1.0.2 captions had no id and were known by their content. Finds the id for one of those. */
export function idFinder(captions) {
  const ids = new Map(captions.map((c) => [`${c.caption}|${c.image_link}`, c.id]));
  return (old) => ids.get(old) ?? old;
}

/** The local calendar day, so a new caption arrives at the viewer's own midnight. */
export const dayOf = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Walks through the captions in random order without repeating any until all have been shown.
 * `state` is plain data: { history: [id], at: index, far: furthest index shown, day }.
 */
export class Deck {
  constructor(captions, state, random = Math.random) {
    this.byId = new Map(captions.map((c) => [c.id, c]));
    this.random = random;
    const saved = state?.history ?? [];
    this.history = saved.filter((id) => this.byId.has(id));
    // If earlier captions have left the list, the positions move back with them.
    const place = (i) => saved.slice(0, (i ?? -1) + 1).filter((id) => this.byId.has(id)).length - 1;
    this.at = place(state?.at);
    this.far = Math.max(this.at, place(state?.far));
    this.day = state?.day ?? "";
    if (this.at < 0) this.next();
  }

  get current() { return this.byId.get(this.history[this.at]); }
  get canGoBack() { return this.at > 0; }
  get isBehind() { return this.at < this.far; }

  /** The caption `next()` will show, chosen now so its picture can load early. */
  peek() {
    if (this.at + 1 >= this.history.length) {
      const seen = new Set(this.history);
      let left = [...this.byId.keys()].filter((id) => !seen.has(id));
      if (!left.length) {
        const last = this.history[this.at];
        this.history = last ? [last] : [];
        this.at = this.far = this.history.length - 1;
        left = [...this.byId.keys()].filter((id) => id !== last);
      }
      this.history.push(left[Math.floor(this.random() * left.length)]);
    }
    return this.byId.get(this.history[this.at + 1]);
  }

  next() {
    this.peek();
    this.at++;
    this.far = Math.max(this.far, this.at);
    return this.current;
  }

  back() { if (this.canGoBack) this.at--; return this.current; }

  /** Makes this the latest caption, so the next day carries on from here instead of after the skipped ones. */
  continueHere() { this.far = this.at; }

  /** Moves on to an unseen caption when the day has changed. Returns whether it moved. */
  newDay(date) {
    const today = dayOf(date), moved = this.day !== "" && this.day !== today;
    this.day = today;
    if (moved) { this.at = this.far; this.next(); }
    return moved;
  }

  toJSON() { return { history: this.history, at: this.at, far: this.far, day: this.day }; }
}
