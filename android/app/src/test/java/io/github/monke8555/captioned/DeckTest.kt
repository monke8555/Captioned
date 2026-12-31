package io.github.monke8555.captioned

import org.junit.Assert.*
import org.junit.Test
import java.io.File

class DeckTest {
    private fun ids(n: Int) = List(n) { "i$it" }
    private fun Deck.reopened(ids: List<String>) = Deck(ids, history.toList(), at, far, day)

    @Test fun readsEveryShippedCaption() {
        val all = parseCsv(File("../../src/captions.csv").readText())
        assertEquals(1742, all.map { it["id"] }.toSet().size)
        assertTrue(all.all { it["image_link"]!!.startsWith("https://en.wikipedia.org/") })
        assertEquals(listOf(mapOf("a" to "x, \"y\"", "b" to "1")), parseCsv("a,b\r\n\"x, \"\"y\"\"\",1"))
    }

    @Test fun showsEveryCaptionOnceBeforeRepeating() {
        val deck = Deck(ids(50))
        val seen = mutableListOf(deck.current)
        repeat(49) { deck.next(); seen += deck.current }
        assertEquals(50, seen.toSet().size)
        deck.next()
        assertNotEquals(seen.last(), deck.current)
    }

    @Test fun keepsThePlaceAndMovesToAnUnseenCaptionOnANewDay() {
        val deck = Deck(ids(20))
        deck.newDay("1")
        val a = deck.current
        deck.next()
        val b = deck.current
        deck.back()
        val again = deck.reopened(ids(20))
        assertEquals(a, again.current)
        assertFalse(again.newDay("1"))
        assertTrue(again.newDay("2"))
        assertFalse(again.current in listOf(a, b))
    }

    @Test fun continuingFromAnEarlierCaptionBringsTheSkippedOnesBack() {
        val deck = Deck(ids(20))
        deck.newDay("1")
        deck.next()
        val skipped = deck.current
        deck.next(); deck.back(); deck.back()
        assertTrue(deck.isBehind)
        deck.continueHere()
        assertFalse(deck.isBehind)
        val again = deck.reopened(ids(20))
        again.newDay("2")
        assertEquals(skipped, again.current)
    }

    @Test fun givesGifFramesTimeOnlyWhenTheyHaveNone() {
        fun frame(delay: Int) = byteArrayOf(0x21, 0xF9.toByte(), 4, 0, delay.toByte(), 0, 0, 0)
        assertArrayEquals(frame(10) + frame(3), withDelays(frame(0) + frame(3)))
    }

    @Test fun knowsWhichVersionIsNewer() {
        assertTrue(isNewer("1.10.0", "1.9.3"))
        assertTrue(isNewer("2.0.0", "1.9.3"))
        assertFalse(isNewer("1.1.0", "1.1.0"))
        assertFalse(isNewer("1.0.9", "1.1.0"))
    }

    @Test fun aChangedListKeepsThePlace() {
        val deck = Deck(ids(5))
        deck.newDay("1")
        deck.next(); deck.next()
        val without = ids(9) - deck.history.first()
        val changed = deck.reopened(without)
        assertEquals(deck.current, changed.current)
        assertFalse(changed.newDay("1"))
        assertEquals(1, Deck(ids(1)).also { it.next() }.history.toSet().size)
    }
}
