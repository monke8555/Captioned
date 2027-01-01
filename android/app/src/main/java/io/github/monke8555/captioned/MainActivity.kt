package io.github.monke8555.captioned

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.Animatable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.ImageView
import android.widget.ListView
import android.widget.TextView
import java.util.concurrent.Executors

/** The current caption, and below it the saved ones. */
class MainActivity : Activity() {
    private val loader = Executors.newFixedThreadPool(3)
    private lateinit var state: State
    private lateinit var top: View
    private var saved = listOf<Caption>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        state = State.get(this)
        setContentView(R.layout.activity)
        val list = findViewById<ListView>(R.id.list)
        top = layoutInflater.inflate(R.layout.top, list, false)
        list.addHeaderView(top, null, false)
        list.adapter = adapter

        top.findViewById<TextView>(R.id.caption).maxLines = Int.MAX_VALUE
        click(R.id.next) { state.next() }
        click(R.id.back) { state.back() }
        click(R.id.like) { state.vote(state.current.id, 1) }
        click(R.id.dislike) { state.vote(state.current.id, -1) }
        click(R.id.save) { state.toggleSaved(state.current.id); listSaved() }
        click(R.id.problem) {}
        top.findViewById<View>(R.id.update).setOnClickListener { update(it as Button) }
        top.findViewById<View>(R.id.article).setOnClickListener { openArticle(state.current) }
        top.findViewById<View>(R.id.add).setOnClickListener {
            getSystemService(AppWidgetManager::class.java)
                .requestPinAppWidget(ComponentName(this, CaptionWidget::class.java), null, null)
        }
    }

    override fun onResume() {
        super.onResume()
        state.newDay()
        val canAdd = getSystemService(AppWidgetManager::class.java).isRequestPinAppWidgetSupported
        top.findViewById<View>(R.id.add).visibility = if (canAdd && !CaptionWidget.exists(this)) View.VISIBLE else View.GONE
        show()
        listSaved()
        showUpdates()
        loader.execute {
            Updater.check(applicationContext)
            runOnUiThread { if (top.findViewById<View>(R.id.update).isEnabled) showUpdates() }
        }
        CaptionWidget.refresh(this)
        askAboutUpdates()
    }

    override fun onStart() {
        super.onStart()
        isOpen = true
    }

    override fun onStop() {
        super.onStop()
        isOpen = false
        CaptionWidget.refresh(this) // an update may have been waiting for this
    }

    /** Only once. After that the button is there for anyone who changes their mind. */
    private fun askAboutUpdates() {
        val prefs = getSharedPreferences("asked", MODE_PRIVATE)
        if (!Updater.canBeSilent() || Updater.isSilent(this) || prefs.getBoolean("updates", false)) return
        prefs.edit().putBoolean("updates", true).apply()
        AlertDialog.Builder(this)
            .setTitle(R.string.ask_updates)
            .setMessage(R.string.ask_updates_why)
            .setPositiveButton(R.string.turn_on) { _, _ -> openUpdatePermission() }
            .setNegativeButton(R.string.not_now, null)
            .show()
    }

    private fun openUpdatePermission() =
        startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))

    /** Offers silent updates while they are off, and a check at any time. */
    private fun showUpdates() {
        top.findViewById<View>(R.id.updates).apply {
            visibility = if (Updater.canBeSilent() && !Updater.isSilent(context)) View.VISIBLE else View.GONE
            setOnClickListener { openUpdatePermission() }
        }
        top.findViewById<Button>(R.id.update).apply {
            isEnabled = true
            text = Updater.available?.let { getString(R.string.update_to, it) } ?: getString(R.string.check)
        }
    }

    /** Looks for a newer version and installs it right away. */
    private fun update(button: Button) {
        button.isEnabled = false
        button.setText(R.string.checking)
        loader.execute {
            val checked = Updater.check(applicationContext, now = true)
            val version = Updater.available
            if (checked && version != null) runOnUiThread { button.text = getString(R.string.updating, version) }
            val worked = checked && (version == null || Updater.install(applicationContext))
            if (worked && version != null) return@execute // Android closes the app, or asks first
            runOnUiThread {
                button.isEnabled = true
                button.text = if (worked) getString(R.string.newest, BuildConfig.VERSION_NAME) else getString(R.string.check_failed)
            }
        }
    }

    companion object {
        @Volatile var isOpen = false
            private set
    }

    override fun onDestroy() {
        super.onDestroy()
        loader.shutdown()
    }

    private fun click(id: Int, change: () -> Unit) = top.findViewById<View>(id).setOnClickListener {
        change()
        show()
        CaptionWidget.refresh(this)
    }

    private fun show() {
        val c = state.current
        val vote = state.voteOf(c.id)
        top.findViewById<TextView>(R.id.caption).text = c.caption
        top.findViewById<TextView>(R.id.article).text = c.article
        top.findViewById<ImageView>(R.id.like).setImageResource(if (vote == 1) R.drawable.ic_like_on else R.drawable.ic_like)
        top.findViewById<ImageView>(R.id.dislike).setImageResource(if (vote == -1) R.drawable.ic_dislike_on else R.drawable.ic_dislike)
        paintSave(top.findViewById(R.id.save), c)
        top.findViewById<ImageView>(R.id.back).apply { isEnabled = state.canGoBack; imageAlpha = if (isEnabled) 255 else 90 }
        val problem = top.findViewById<View>(R.id.problem)
        problem.visibility = View.GONE
        picture(top.findViewById(R.id.picture), c) { problem.visibility = View.VISIBLE }
    }

    private fun paintSave(button: ImageView, c: Caption) {
        val on = state.isSaved(c.id)
        button.setImageResource(if (on) R.drawable.ic_save_on else R.drawable.ic_save)
        button.contentDescription = getString(if (on) R.string.unsave else R.string.save)
    }

    private fun picture(view: ImageView, c: Caption, failed: () -> Unit = {}) {
        view.contentDescription = c.caption
        if (view.tag == c.id && view.drawable != null) return
        view.tag = c.id
        view.setImageDrawable(null)
        loader.execute {
            val picture = Pictures.loadMoving(applicationContext, c)
            runOnUiThread {
                if (view.tag != c.id) return@runOnUiThread // it shows another caption by now
                if (picture == null) return@runOnUiThread failed()
                view.setImageDrawable(picture)
                (picture as? Animatable)?.start()
            }
        }
    }

    private fun listSaved() {
        saved = state.savedList
        top.findViewById<View>(R.id.empty).visibility = if (saved.isEmpty()) View.VISIBLE else View.GONE
        adapter.notifyDataSetChanged()
    }

    private fun openArticle(c: Caption) {
        try { startActivity(articleIntent(c)) } catch (_: ActivityNotFoundException) {} // no browser
    }

    private val adapter = object : BaseAdapter() {
        override fun getCount() = saved.size
        override fun getItem(i: Int) = saved[i]
        override fun getItemId(i: Int) = i.toLong()
        override fun getView(i: Int, old: View?, parent: ViewGroup): View {
            val view = old ?: layoutInflater.inflate(R.layout.saved, parent, false)
            val c = saved[i]
            view.findViewById<TextView>(R.id.caption).text = c.caption
            view.findViewById<TextView>(R.id.article).apply { text = c.article; setOnClickListener { openArticle(c) } }
            view.findViewById<ImageView>(R.id.save).apply {
                paintSave(this, c)
                // A removed caption stays in view until the list is next opened, so a slip is easy to undo.
                setOnClickListener {
                    state.toggleSaved(c.id, c)
                    paintSave(this, c)
                    show()
                    CaptionWidget.refresh(this@MainActivity)
                }
            }
            picture(view.findViewById(R.id.picture), c)
            return view
        }
    }
}
