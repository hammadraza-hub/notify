package com.priorityalerts.mobile

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import com.android.billingclient.api.*
import com.android.billingclient.api.BillingClient.BillingResponseCode as Code
import com.priorityalerts.bridge.R

internal object Premium {
    const val PRODUCT = "premium_personalization"
    val themes = setOf("sky", "mint", "lilac")
    val tones = mapOf("priority_ping" to R.raw.priority_ping, "aurora" to R.raw.aurora, "harbor" to R.raw.harbor)
    fun prefs(context: Context) = context.getSharedPreferences("personalization", Context.MODE_PRIVATE)
    fun owned(context: Context) = prefs(context).getBoolean("owned", false)
    fun tone(context: Context): String = if (owned(context))
        prefs(context).getString("tone", null)?.takeIf { it in tones } ?: "priority_ping" else "priority_ping"

    fun acceptPrice(currency: String, micros: Long) = micros > 0 && (currency != "USD" || micros == 990000L)
    fun eligible(app: String, source: String, products: List<String>, token: String, suspended: Boolean) =
        source == app && PRODUCT in products && token.isNotBlank() && !suspended
}

// Play is the source of ownership. Never grant from a UI flag or an activity result.
internal class PremiumBilling(private val context: Context, private val emit: (Bundle) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val data = Premium.prefs(context)
    private val client = BillingClient.newBuilder(context)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .setListener { result, _ -> main.post { if (!closed) purchaseResult(result.responseCode) } }
        .build()
    private var closed = false
    private var connecting = false
    private var checkout = false
    private var epoch = 0
    private var price = ""
    private var status = "loading"
    private var retry = 0
    private val retryAck = Runnable { if (!closed) sync() }

    private fun publish(next: String) {
        status = next
        emit(Bundle().apply {
            putString("status", status)
            putString("price", price)
            putBoolean("owned", Premium.owned(context))
            putString("theme", if (Premium.owned(context)) data.getString("theme", "sky") else "sky")
            putString("tone", Premium.tone(context))
        })
    }

    fun action(action: String, value: String, activity: Activity?) {
        when (action) {
            "sync", "restore" -> sync(action == "restore")
            "buy" -> {
                if (checkout || Premium.owned(context) || status !in setOf("available", "cancelled", "notOwned") || price.isBlank() ||
                    price != value || activity == null || !client.isReady) {
                    if (!checkout) sync()
                    return
                }
                checkout = true
                publish("checkout")
                loadOffer(++epoch, activity, false)
            }
            "theme", "tone" -> {
                require(Premium.owned(context)) { "Premium is not active." }
                require(if (action == "theme") value in Premium.themes else value in Premium.tones)
                data.edit().putString(action, value).apply()
                if (action == "tone") {
                    Alerts.channels(context)
                    Runtime.changed()
                }
                publish(status)
            }
            else -> error("Unknown purchase action.")
        }
    }

    private fun sync(restore: Boolean = false) {
        if (closed || checkout || connecting) return
        publish("loading")
        val request = ++epoch
        if (client.isReady) return query(request, restore)
        connecting = true
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                connecting = false
                if (closed || request != epoch) return
                if (result.responseCode == Code.OK) query(request, restore) else publish("unavailable")
            }
            override fun onBillingServiceDisconnected() {
                connecting = false
                if (!closed && !checkout) publish("unavailable")
            }
        })
    }

    private fun query(request: Int, restore: Boolean) {
        val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
        client.queryPurchasesAsync(params) { result, purchases ->
            main.post {
                if (closed || request != epoch) return@post
                if (result.responseCode != Code.OK) return@post publish("unavailable")
                val valid = purchases.filter {
                    Premium.eligible(context.packageName, it.packageName, it.products, it.purchaseToken, it.isSuspended)
                }
                val paid = valid.firstOrNull { it.purchaseState == Purchase.PurchaseState.PURCHASED }
                val owned = paid != null
                // A failed query must never erase an offline purchase. Successful queries reconcile refunds.
                if (owned != Premium.owned(context)) {
                    data.edit().putBoolean("owned", owned).apply()
                    Runtime.changed()
                }
                main.removeCallbacks(retryAck)
                when {
                    paid != null -> {
                        publish(if (restore) "restored" else "owned")
                        if (!paid.isAcknowledged) acknowledge(paid.purchaseToken, request)
                    }
                    valid.any { it.purchaseState == Purchase.PurchaseState.PENDING } -> publish("pending")
                    else -> loadOffer(request, null, restore)
                }
            }
        }
    }

    private fun acknowledge(token: String, request: Int) {
        val params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build()
        client.acknowledgePurchase(params) { result ->
            main.post {
                if (closed || request != epoch) return@post
                if (result.responseCode == Code.OK) retry = 0
                else {
                    publish("confirming")
                    main.postDelayed(retryAck, 5000L shl minOf(retry++, 6))
                }
            }
        }
    }

    private fun loadOffer(request: Int, activity: Activity?, restore: Boolean) {
        val product = QueryProductDetailsParams.Product.newBuilder().setProductId(Premium.PRODUCT)
            .setProductType(BillingClient.ProductType.INAPP).build()
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(listOf(product)).build()) { result, products ->
            main.post {
                if (closed || request != epoch) return@post
                val details = products.productDetailsList.firstOrNull { it.productId == Premium.PRODUCT }
                val offer = details?.oneTimePurchaseOfferDetailsList?.firstOrNull {
                    it.rentalDetails == null && it.preorderDetails == null && it.offerId == null &&
                        (it.purchaseOptionId == "buy" || it.purchaseOptionId == null)
                }
                if (result.responseCode != Code.OK || details == null || offer == null ||
                    !Premium.acceptPrice(offer.priceCurrencyCode, offer.priceAmountMicros)) {
                    checkout = false
                    price = ""
                    return@post publish("unavailable")
                }
                val changed = price != offer.formattedPrice
                price = offer.formattedPrice
                // The React Native sheet owns window focus while the activity is still resumed.
                if (activity == null || changed || activity.isFinishing || activity.isDestroyed ||
                    (activity as? LifecycleOwner)?.lifecycle?.currentState != Lifecycle.State.RESUMED) {
                    checkout = false
                    return@post publish(if (restore) "notOwned" else "available")
                }
                val item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details)
                offer.offerToken?.takeIf { it.isNotBlank() }?.let { item.setOfferToken(it) }
                val flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(item.build())).build()
                activity.intent.putExtra("skipReviewVisit", true)
                val code = runCatching { client.launchBillingFlow(activity, flow).responseCode }.getOrDefault(Code.ERROR)
                if (code != Code.OK) purchaseResult(code)
            }
        }
    }

    private fun purchaseResult(code: Int) {
        checkout = false
        when (code) {
            Code.OK, Code.ITEM_ALREADY_OWNED -> sync()
            Code.USER_CANCELED -> publish("cancelled")
            else -> publish("failed")
        }
    }

    fun close() {
        closed = true
        main.removeCallbacksAndMessages(null)
        client.endConnection()
    }
}
