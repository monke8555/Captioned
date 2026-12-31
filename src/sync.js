const SERVER = "https://captioned.omerhijazi.workers.dev";
const BATCH = 40; // the most the server takes at once

/** The newest list as { version, captions }, or null when `have` is still the newest. */
export async function fetchList(have, get = fetch) {
  const r = await get(`${SERVER}/captions?have=${have ?? ""}`);
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`The server answered ${r.status}`);
  const list = await r.json();
  if (!Number.isInteger(list.version) || !list.captions?.length) throw new Error("Not a caption list");
  return list;
}

/**
 * Remembers likes and dislikes, and sends them and the saves to the server.
 * What can't be sent waits, also through a restart. `state` is plain data:
 * { device: random id, votes: { id: 1 or -1 }, waiting: [id] }.
 */
export class Reactions {
  constructor(state, isSaved, keep, post = (...args) => fetch(...args)) {
    this.device = state?.device ?? crypto.randomUUID();
    this.votes = state?.votes ?? {};
    this.waiting = state?.waiting ?? [];
    this.isSaved = isSaved;
    this.keep = keep;
    this.post = post;
  }

  voteOf(id) { return this.votes[id] ?? 0; }

  /** Pressing the same thumb again takes the vote back. */
  vote(id, vote) {
    if (this.voteOf(id) === vote) delete this.votes[id];
    else this.votes[id] = vote;
    this.changed(id);
  }

  changed(id) {
    if (!this.waiting.includes(id)) this.waiting.push(id);
    this.keep(this.toJSON());
    this.send();
  }

  async send() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.waiting.length) {
        const reactions = this.waiting.slice(0, BATCH).map((id) => this.#now(id));
        const r = await this.post(`${SERVER}/reactions`, {
          method: "POST",
          body: JSON.stringify({ device: this.device, reactions }),
        });
        if (!r.ok && r.status !== 400) break; // 400 would be refused every time, so let it go
        // Anything changed again while this was on its way still has to be sent.
        const sent = new Map(reactions.map((x) => [x.id, JSON.stringify(x)]));
        this.waiting = this.waiting.filter((id) => sent.get(id) !== JSON.stringify(this.#now(id)));
        this.keep(this.toJSON());
      }
    } catch {} // offline: it is sent later
    this.sending = false;
  }

  #now(id) { return { id, vote: this.voteOf(id), saved: this.isSaved(id) }; }

  toJSON() { return { device: this.device, votes: this.votes, waiting: this.waiting }; }
}
