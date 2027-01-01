package io.github.monke8555.captioned

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageInstaller.SessionParams
import android.os.Build
import org.json.JSONObject

private const val CHECK_EVERY = 6 * 60 * 60 * 1000L

/** Updates the app from its releases. Android itself refuses an update that isn't signed with our key. */
object Updater {
    /** The version that can be installed, once a check has found one. */
    @Volatile var available: String? = null
        private set
    private var checked = 0L

    /** From Android 12 an app that may install apps can update itself without asking. */
    fun canBeSilent() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    fun isSilent(context: Context) = canBeSilent() && context.packageManager.canRequestPackageInstalls()

    /** Checks every few hours, or [now]. Returns whether that worked. Not for the main thread. */
    @Synchronized fun check(context: Context, now: Boolean = false): Boolean {
        val check = if (!now && System.currentTimeMillis() - checked < CHECK_EVERY) Result.success(Unit) else runCatching {
            val latest = connect("${BuildConfig.UPDATES}/latest.json").inputStream.bufferedReader().use { it.readText() }
            available = JSONObject(latest).getString("version").takeIf { isNewer(it, BuildConfig.VERSION_NAME) }
            checked = System.currentTimeMillis()
        }
        // Updating closes the app, so wait until nobody is looking at it.
        if (available != null && isSilent(context) && !MainActivity.isOpen) install(context)
        return check.isSuccess
    }

    /** Returns whether Android got the update to install. Not for the main thread. */
    fun install(context: Context) = runCatching {
        val version = available!!
        val installer = context.packageManager.packageInstaller
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val params = SessionParams(SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        if (canBeSilent()) params.setRequireUserAction(SessionParams.USER_ACTION_NOT_REQUIRED)
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("captioned.apk", 0, -1).use { out ->
                connect("${BuildConfig.UPDATES}/Captioned_${version}_android.apk").inputStream.use { it.copyTo(out) }
                session.fsync(out)
            }
            val mutable = if (canBeSilent()) PendingIntent.FLAG_MUTABLE else 0 // Android adds the result to it
            val result = Intent(context, UpdateResult::class.java)
            session.commit(PendingIntent.getBroadcast(context, id, result, mutable).intentSender)
        }
    }.isSuccess
}

fun isNewer(version: String, than: String): Boolean {
    val (a, b) = listOf(version, than).map { v -> v.split(".").map { it.toIntOrNull() ?: 0 } }
    return a.zip(b).firstOrNull { (x, y) -> x != y }?.let { (x, y) -> x > y } ?: false
}

/** Shows Android's own question when it wants one. */
class UpdateResult : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, 0) != PackageInstaller.STATUS_PENDING_USER_ACTION) return
        val question = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
        if (MainActivity.isOpen) context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
