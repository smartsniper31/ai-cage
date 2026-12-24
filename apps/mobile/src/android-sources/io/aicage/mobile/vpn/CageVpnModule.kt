// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- CageVpnModule (React Native NativeModule)
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.VpnService
import android.os.Environment
import android.security.KeyChain
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

// CageVpnModule -- React Native NativeModule that exposes VPN control
// and PII caging to the TypeScript layer.
//
// EXPOSED METHODS (callable from TypeScript via NativeModules.CageVpn):
//   prepareVpn()              -> Promise<boolean>
//   startVpn()                -> Promise<void>
//   stopVpn()                 -> Promise<void>
//   getVpnStatus()            -> Promise<boolean>
//   cageText(text)            -> Promise<string>
//   installCaCert()           -> Promise<boolean|string>
//   isCaCertInstalled()       -> Promise<boolean>
//   resetCa()                 -> Promise<string>   -- new fingerprint after reset
//   getCaFingerprint()        -> Promise<string>   -- SHA-256 of current CA
//   getCaSubject()            -> Promise<string>   -- Subject DN of current CA
//
// EVENTS emitted to JavaScript (via DeviceEventEmitter):
//   'VpnStatusChanged'    -- { active: boolean }
//   'CageEvent'           -- { caged: number, timestamp: number }
class CageVpnModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        const val MODULE_NAME = "CageVpn"
        private const val VPN_REQUEST_CODE          = 7777
        private const val CERT_INSTALL_REQUEST_CODE = 7778
        private const val PREF_CONSENT_GIVEN = "ai_cage_vpn_consent_v1"

        // Thread-safe singletons -- set when the RN module is constructed.
        // AiCageVpnService reads these to pass to LocalMitmProxy.
        @Volatile
        var sharedCageNativeModule: CageNativeModule? = null
            private set

        // Single LocalCertManager shared between CageVpnModule and LocalMitmProxy.
        // Context is set when the RN module is first constructed so the CA
        // can be persisted to and reloaded from app-private internal storage.
        @Volatile
        var sharedCertManager: LocalCertManager = LocalCertManager()
            private set
    }

    private var vpnPermissionPromise: Promise? = null
    private var consentGiven: Boolean = false
    private var vpnPermissionTimer: java.util.Timer? = null
    private val certManager = sharedCertManager.also {
        // Pass the application context so the CA can be persisted to private storage.
        // We re-create sharedCertManager with context on first module construction.
        if (sharedCertManager.context == null) {
            sharedCertManager = LocalCertManager(reactContext.applicationContext)
        }
    }.let { sharedCertManager }
    private val cageNativeModule = CageNativeModule(reactContext).also {
        sharedCageNativeModule = it
    }
    private val cageBridge = CageBridge().also { it.setNativeModule(cageNativeModule) }

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val active = intent.getBooleanExtra("active", false)
            emitVpnStatusEvent(active)
        }
    }

    init {
        reactContext.addActivityEventListener(this)
        reactContext.registerReceiver(
            statusReceiver,
            IntentFilter("io.aicage.mobile.vpn.STATUS"),
            Context.RECEIVER_NOT_EXPORTED,
        )
    }

    override fun getName(): String = MODULE_NAME

    // -- prepareVpn -----------------------------------------------------------

    // Requests Android's VPN permission dialog.
    // Must be called before startVpn().
    // Returns true if permission was already granted (no dialog shown).
    @ReactMethod
    fun prepareVpn(promise: Promise) {
        val activity = currentActivity ?: run {
            promise.reject("NO_ACTIVITY", "No active Android Activity -- try reopening the app")
            return
        }

        val intent = VpnService.prepare(activity)
        if (intent == null) {
            consentGiven = true
            promise.resolve(true)
            return
        }

        vpnPermissionTimer?.cancel()
        vpnPermissionPromise = promise

        activity.startActivityForResult(intent, VPN_REQUEST_CODE)

        vpnPermissionTimer = java.util.Timer().also { timer ->
            timer.schedule(object : java.util.TimerTask() {
                override fun run() {
                    val pending = vpnPermissionPromise ?: return
                    vpnPermissionPromise = null
                    Log.w(MODULE_NAME, "prepareVpn timed out -- dialog may have been blocked by system")
                    pending.reject(
                        "VPN_DIALOG_TIMEOUT",
                        "The Android VPN permission dialog did not appear. " +
                        "Please go to Settings -> Apps -> AI CAGE -> Permissions and enable VPN manually.",
                    )
                }
            }, 8000L)
        }
    }

    // -- startVpn -------------------------------------------------------------

    // Starts the AI CAGE VPN service.
    // Requires prepareVpn() to have resolved with true first.
    @ReactMethod
    fun startVpn(promise: Promise) {
        if (!consentGiven) {
            promise.reject(
                "CONSENT_REQUIRED",
                "Call prepareVpn() and obtain user consent before starting the VPN.",
            )
            return
        }

        try {
            val intent = Intent(reactContext, AiCageVpnService::class.java).apply {
                action = AiCageVpnService.ACTION_START
            }
            reactContext.startForegroundService(intent)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("VPN_START_FAILED", e.message ?: "Unknown error")
        }
    }

    // -- stopVpn --------------------------------------------------------------

    @ReactMethod
    fun stopVpn(promise: Promise) {
        try {
            val intent = Intent(reactContext, AiCageVpnService::class.java).apply {
                action = AiCageVpnService.ACTION_STOP
            }
            reactContext.startService(intent)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("VPN_STOP_FAILED", e.message ?: "Unknown error")
        }
    }

    // -- getVpnStatus ---------------------------------------------------------

    @ReactMethod
    fun getVpnStatus(promise: Promise) {
        val prefs = reactContext.getSharedPreferences("ai_cage_vpn_state", Context.MODE_PRIVATE)
        val active = prefs.getBoolean("vpn_active", false)
        promise.resolve(active)
    }

    // -- cageText (test helper) ------------------------------------------------

    @ReactMethod
    fun cageText(text: String, promise: Promise) {
        try {
            val result = cageBridge.cageRequestBody(text)
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("CAGE_ERROR", e.message ?: "Cage failed")
        }
    }

    // -- isCaCertInstalled ----------------------------------------------------

    // Checks whether the AI CAGE CA is present in the Android user trust store
    // by comparing SHA-256 fingerprints.
    //
    // WHY FINGERPRINT, NOT encoded bytes:
    //   Android may re-encode the DER when storing the certificate in the
    //   KeyStore, changing the byte order of extensions or padding.
    //   Comparing encoded bytes directly (contentEquals) fails in this case.
    //   SHA-256 of the DER is stable — it is what Android Settings shows
    //   in "Trusted Credentials → User".
    //
    // Returns true ONLY if the fingerprint of our current persistent CA
    // is found in the AndroidCAStore. No file on disk, no Downloads folder.
    @ReactMethod
    fun isCaCertInstalled(promise: Promise) {
        try {
            val caCertDer = certManager.getCaCertDer()
            val md = java.security.MessageDigest.getInstance("SHA-256")
            val ourFingerprint = md.digest(caCertDer)

            val ourFpHex = ourFingerprint.joinToString(":") { "%02X".format(it) }
            Log.i("AiCageVpn", "isCaCertInstalled — our CA fingerprint: $ourFpHex")

            // AndroidCAStore iterates both system and user-installed CAs
            val ks = java.security.KeyStore.getInstance("AndroidCAStore")
            ks.load(null, null)

            var found = false
            for (alias in ks.aliases()) {
                try {
                    val cert = ks.getCertificate(alias)
                        as? java.security.cert.X509Certificate ?: continue
                    val fp = md.digest(cert.encoded)
                    if (fp.contentEquals(ourFingerprint)) {
                        Log.i("AiCageVpn", "isCaCertInstalled — MATCH found at alias: $alias")
                        found = true
                        break
                    }
                } catch (_: Exception) { /* skip corrupt entries */ }
            }

            if (!found) {
                Log.i("AiCageVpn", "isCaCertInstalled — NOT found in AndroidCAStore")
            }
            promise.resolve(found)
        } catch (e: Exception) {
            Log.w("AiCageVpn", "isCaCertInstalled check failed: ${e.message}")
            promise.resolve(false)
        }
    }

    // -- installCaCert --------------------------------------------------------

    // Installs the AI CAGE CA certificate via Android KeyChain.
    //
    // DESIGN: KeyChain.createInstallIntent() ONLY — no file, no Downloads,
    // no MediaStore, no file picker.
    //
    // The certificate bytes are passed DIRECTLY in memory via EXTRA_CERTIFICATE.
    // Android shows its native "Name the certificate" dialog immediately.
    //
    // If the Activity is unavailable (app backgrounded), the promise resolves
    // with the string "no_activity" so the JS layer can show a retry message.
    //
    // Returns:
    //   true       — KeyChain intent launched successfully
    //   "no_activity" — no foreground Activity available, user should retry
    @ReactMethod
    fun installCaCert(promise: Promise) {
        try {
            val certDer = certManager.getCaCertDer()

            val fpHex = java.security.MessageDigest.getInstance("SHA-256")
                .digest(certDer)
                .joinToString(":") { "%02X".format(it) }
            Log.i("AiCageVpn", "installCaCert — CA fingerprint to install: $fpHex")
            Log.i("AiCageVpn", "installCaCert — CA subject: ${certManager.getCaSubject()}")

            val activity = currentActivity ?: run {
                Log.w("AiCageVpn", "installCaCert — no foreground Activity, cannot launch KeyChain intent")
                promise.resolve("no_activity")
                return
            }

            // Pass the certificate bytes directly — no file, no file picker.
            // Android opens its native "Name the certificate" dialog immediately.
            val intent = KeyChain.createInstallIntent().apply {
                putExtra(KeyChain.EXTRA_CERTIFICATE, certDer)
                putExtra(KeyChain.EXTRA_NAME, "AI CAGE Local CA")
            }

            activity.startActivityForResult(intent, CERT_INSTALL_REQUEST_CODE)
            Log.i("AiCageVpn", "installCaCert — KeyChain intent launched")
            promise.resolve(true)

        } catch (e: Exception) {
            Log.e("AiCageVpn", "installCaCert error: ${e.message}")
            promise.reject("CERT_INSTALL_ERROR", e.message ?: "Certificate install failed")
        }
    }

    // -- ActivityEventListener ------------------------------------------------

    override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
    ) {
        when (requestCode) {
            VPN_REQUEST_CODE -> {
                vpnPermissionTimer?.cancel()
                vpnPermissionTimer = null

                val promise = vpnPermissionPromise ?: return
                vpnPermissionPromise = null

                if (resultCode == Activity.RESULT_OK) {
                    consentGiven = true
                    promise.resolve(true)
                } else {
                    consentGiven = false
                    promise.resolve(false)
                }
            }
            // CERT_INSTALL_REQUEST_CODE is intentionally NOT handled here.
            // Android does not reliably report whether the user confirmed or
            // cancelled the CA installation — RESULT_OK can be returned even
            // when the user tapped "Cancel" on some ROMs (OPPO, Xiaomi).
            // Certificate installation success is verified explicitly via
            // the isCaCertInstalled() method instead.
        }
    }

    override fun onNewIntent(intent: Intent?) {}

    // -- Event emitter --------------------------------------------------------

    private fun emitVpnStatusEvent(active: Boolean) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("VpnStatusChanged", Arguments.createMap().apply {
                putBoolean("active", active)
            })
    }

    // -- resetCa --------------------------------------------------------------

    // Deletes the stored CA files, forces a new CA to be generated, and returns
    // the SHA-256 fingerprint of the new CA.
    //
    // After calling this, the user MUST reinstall the new CA cert via
    // installCaCert(). The old CA installed on the device will be rejected by
    // the proxy because it no longer matches the CA used for TLS interception.
    //
    // This method also clears the per-host SSLContext cache in LocalCertManager
    // so all new connections use certificates signed by the new CA.
    @ReactMethod
    fun resetCa(promise: Promise) {
        try {
            Log.i(MODULE_NAME, "resetCa() invoked from JS layer")
            val newFingerprint = certManager.resetCa()
            Log.i(MODULE_NAME, "resetCa() complete — new fingerprint: $newFingerprint")
            promise.resolve(newFingerprint)
        } catch (e: Exception) {
            Log.e(MODULE_NAME, "resetCa() failed: ${e.message}")
            promise.reject("RESET_CA_ERROR", e.message ?: "CA reset failed")
        }
    }

    // -- getCaFingerprint -----------------------------------------------------

    // Returns the SHA-256 fingerprint of the current CA certificate as a
    // colon-separated uppercase hex string, e.g. "4A:B1:C2:...".
    // This is the format displayed by Android Settings → Trusted Credentials.
    // Use this to verify the installed CA matches the one used by the proxy.
    @ReactMethod
    fun getCaFingerprint(promise: Promise) {
        try {
            val fp = certManager.getCaFingerprint()
            Log.i(MODULE_NAME, "getCaFingerprint: $fp")
            promise.resolve(fp)
        } catch (e: Exception) {
            promise.reject("FINGERPRINT_ERROR", e.message ?: "Could not compute fingerprint")
        }
    }

    // -- getCaSubject ---------------------------------------------------------

    // Returns the RFC2253 Subject DN of the current CA certificate.
    // Expected value: "C=TN,O=AI CAGE,CN=AI CAGE Local CA"
    // Any deviation means the loaded CA is a stale/manual one and resetCa()
    // should be called.
    @ReactMethod
    fun getCaSubject(promise: Promise) {
        try {
            val subject = certManager.getCaSubject()
            Log.i(MODULE_NAME, "getCaSubject: $subject")
            promise.resolve(subject)
        } catch (e: Exception) {
            promise.reject("SUBJECT_ERROR", e.message ?: "Could not read CA subject")
        }
    }
}
