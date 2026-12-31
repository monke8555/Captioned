package io.github.monke8555.captioned

import kotlin.random.Random

/**
 * Walks through the captions in random order without repeating any until all have been shown.
 * The same rules as Deck in src/captions.js.
 */
class Deck(
    ids: Collection<String>,
    history: List<String> = emptyList(),
    at: Int = -1,
    far: Int = -1,
    day: String = "",
    private val random: Random = Random,
) {
    private val ids = ids.toSet()
    val history = history.filter { it in this.ids }.toMutableList()
    var at = place(history, at)
        private set
    var far = maxOf(this.at, place(history, far))
        private set
    var day = day
        private set

    init { if (this.at < 0) next() }

    /** If earlier captions have left the list, the positions move back with them. */
    private fun place(before: List<String>, i: Int) = before.take(i + 1).count { it in ids } - 1

    val current get() = history[at]
    val canGoBack get() = at > 0
    val isBehind get() = at < far

    /** The caption [next] will show, chosen now so its picture can load early. */
    fun peek(): String {
        if (at + 1 >= history.size) {
            var left = ids - history.toSet()
            if (left.isEmpty()) {
                val last = history.getOrNull(at)
                history.clear()
                if (last != null) history += last
                at = history.size - 1
                far = at
                left = if (ids.size > 1) ids - setOfNotNull(last) else ids
            }
            history += left.random(random)
        }
        return history[at + 1]
    }

    fun next() {
        peek()
        at++
        far = maxOf(far, at)
    }

    fun back() { if (canGoBack) at-- }

    /** Makes this the latest caption, so the next day carries on from here instead of after the skipped ones. */
    fun continueHere() { far = at }

    /** Moves on to an unseen caption when the day has changed. Returns whether it moved. */
    fun newDay(today: String): Boolean {
        val moved = day != "" && day != today
        day = today
        if (moved) { at = far; next() }
        return moved
    }
}

/** Parses CSV text into one map per row, keyed by the header. */
fun parseCsv(text: String): List<Map<String, String>> {
    val rows = mutableListOf<List<String>>()
    var row = mutableListOf<String>()
    val cell = StringBuilder()
    var quoted = false
    fun endCell() { row += cell.toString(); cell.clear() }
    fun endRow() { endCell(); rows += row; row = mutableListOf() }
    var i = 0
    while (i < text.length) {
        val ch = text[i]
        when {
            quoted && ch == '"' && text.getOrNull(i + 1) == '"' -> { cell.append('"'); i++ }
            ch == '"' -> quoted = !quoted
            quoted -> cell.append(ch)
            ch == ',' -> endCell()
            ch == '\n' -> endRow()
            ch != '\r' -> cell.append(ch)
        }
        i++
    }
    if (cell.isNotEmpty() || row.isNotEmpty()) endRow()
    val head = rows.first()
    return rows.drop(1).filter { it.size == head.size }.map { head.zip(it).toMap() }
}
