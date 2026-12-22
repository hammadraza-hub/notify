package com.priorityalerts.mobile

import android.content.Context

object AppReview {
    private fun prefs(context: Context) = context.getSharedPreferences("app_review", Context.MODE_PRIVATE)

    @Volatile internal var pending = false
        private set

    fun onOpen(context: Context) {
        val data = prefs(context)
        val visits = data.getInt("visits", 0)
        if (visits >= 2 || data.contains("rating")) return
        data.edit().putInt("visits", visits + 1).apply()
        if (visits == 1) {
            pending = true
            Runtime.changed()
        }
    }

    internal fun shown() {
        pending = false
    }

    internal fun read(context: Context): Map<String, Any> {
        val data = prefs(context)
        return mapOf("rating" to data.getInt("rating", 0), "comment" to data.getString("comment", "").orEmpty())
    }

    internal fun save(context: Context, rating: Int, comment: String): Boolean {
        require(rating in 1..5 && comment.length <= 500) { "Choose 1 to 5 stars and use at most 500 characters." }
        check(prefs(context).edit().putInt("rating", rating).putString("comment", comment.trim())
            .putInt("visits", 2).commit()) { "Could not save review." }
        pending = false
        return true
    }
}
