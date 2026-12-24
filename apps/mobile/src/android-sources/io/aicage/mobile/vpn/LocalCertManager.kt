// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- Local Certificate Manager
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

import android.content.Context
import android.util.Log
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.AuthorityKeyIdentifier
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.GeneralName
import org.bouncycastle.asn1.x509.GeneralNames
import org.bouncycastle.asn1.x509.KeyUsage
import org.bouncycastle.asn1.x509.SubjectKeyIdentifier
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509ExtensionUtils
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.math.BigInteger
import java.security.*
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.*
import javax.net.ssl.*

// LocalCertManager -- generates and manages the on-device CA certificate.
//
// PERSISTENCE DESIGN:
//   The CA is generated ONCE and stored in the app's private internal storage
//   (not accessible to other apps, not backed up). On every subsequent restart,
//   the same CA is reloaded from disk.
//
//   This means the user only needs to install the CA certificate ONCE.
//   If the app is uninstalled or storage is cleared, a new CA is generated
//   and the user must install it again — which is correct behaviour.
//
// SECURITY CONTRACT:
//   - The CA private key is stored in app-private internal storage only.
//   - It is NEVER transmitted, exported, or backed up.
//   - The CA signs per-host certificates for known AI endpoints only.
//   - Certificates are generated with BouncyCastle (bcpkix-jdk18on:1.78.1).
//   - CA validity: 10 years. Per-host validity: 1 year.
//
// REQUIRED EXTENSIONS (Android KeyChain):
//   SubjectKeyIdentifier + AuthorityKeyIdentifier are mandatory for Android
//   KeyChain to accept the certificate during installation. Without them,
//   Android silently rejects the cert with "not installed".
//
// DEPENDENCIES (android/app/build.gradle):
//   implementation("org.bouncycastle:bcpkix-jdk18on:1.78.1")
//   implementation("org.bouncycastle:bcprov-jdk18on:1.78.1")
class LocalCertManager(internal val context: Context? = null) {

    companion object {
        private const val TAG               = "AiCageCertManager"
        private const val KEY_SIZE          = 2048
        private const val SIGN_ALGORITHM    = "SHA256WithRSAEncryption"
        private const val VALIDITY_DAYS_CA  = 3650
        private const val VALIDITY_DAYS_HOST = 365

        // File names for persistent CA storage in app private directory
        private const val CA_CERT_FILE = "ai_cage_ca_cert.der"
        private const val CA_KEY_FILE  = "ai_cage_ca_key.der"

        // CA Subject — must stay constant so the user-visible name never changes
        private const val CA_SUBJECT = "CN=AI CAGE Local CA, O=AI CAGE, C=TN"
    }

    private val extUtils = JcaX509ExtensionUtils()
    private val hostContextCache = mutableMapOf<String, SSLContext>()

    // The CA pair — loaded from disk or generated fresh on first run.
    // Lazy so it is only initialized when first accessed.
    private val caPair: Pair<KeyPair, X509Certificate> by lazy { loadOrGenerateCa() }

    // -- Public API ------------------------------------------------------------

    fun getSslContextForHost(host: String): SSLContext {
        return hostContextCache.getOrPut(host) {
            val (caKeyPair, caCert) = caPair
            val (hostKeyPair, hostCert) = generateHostCert(host, caKeyPair, caCert)
            buildSslContext(hostKeyPair, hostCert, caCert)
        }
    }

    fun getKeyManagers(host: String): Array<KeyManager> {
        val (caKeyPair, caCert) = caPair
        val (hostKeyPair, hostCert) = generateHostCert(host, caKeyPair, caCert)
        val ks = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setKeyEntry("host", hostKeyPair.private, null, arrayOf(hostCert, caCert))
        }
        return KeyManagerFactory
            .getInstance(KeyManagerFactory.getDefaultAlgorithm())
            .apply { init(ks, null) }
            .keyManagers
    }

    // Returns the DER-encoded CA certificate bytes for installation.
    fun getCaCertDer(): ByteArray = caPair.second.encoded

    // -- CA persistence --------------------------------------------------------

    // Loads the CA from app private storage if it exists and is valid.
    // Generates a new CA if not found or corrupted, then persists it.
    private fun loadOrGenerateCa(): Pair<KeyPair, X509Certificate> {
        val ctx = context

        if (ctx != null) {
            val certFile = File(ctx.filesDir, CA_CERT_FILE)
            val keyFile  = File(ctx.filesDir, CA_KEY_FILE)

            if (certFile.exists() && keyFile.exists()) {
                try {
                    val cert = loadCertFromFile(certFile)
                    val keyPair = loadKeyPairFromFile(keyFile)
                    // Validate: check cert is not expired and subject matches
                    cert.checkValidity()
                    if (cert.subjectX500Principal.name.contains("AI CAGE")) {
                        Log.i(TAG, "CA loaded from storage — serial ${cert.serialNumber}")
                        return Pair(keyPair, cert)
                    }
                    Log.w(TAG, "CA on disk has unexpected subject — regenerating")
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to load persisted CA (${e.message}) — regenerating")
                }
            }
        }

        // Generate fresh CA
        Log.i(TAG, "Generating new on-device CA keypair (RSA-$KEY_SIZE)")
        val keyPair = newRsaKeyPair()
        val cert = buildCaCert(keyPair)
        Log.i(TAG, "New CA ready — serial ${cert.serialNumber}")

        // Persist to private storage if context is available
        if (ctx != null) {
            try {
                File(ctx.filesDir, CA_CERT_FILE).writeBytes(cert.encoded)
                File(ctx.filesDir, CA_KEY_FILE).writeBytes(keyPair.private.encoded)
                Log.i(TAG, "CA persisted to private storage")
            } catch (e: Exception) {
                Log.w(TAG, "Could not persist CA (${e.message}) — will regenerate on next start")
            }
        } else {
            Log.w(TAG, "No Context provided — CA will NOT be persisted (in-memory only)")
        }

        return Pair(keyPair, cert)
    }

    private fun loadCertFromFile(file: File): X509Certificate {
        val cf = CertificateFactory.getInstance("X.509")
        return cf.generateCertificate(file.inputStream()) as X509Certificate
    }

    private fun loadKeyPairFromFile(file: File): KeyPair {
        val keyBytes = file.readBytes()
        val keySpec = java.security.spec.PKCS8EncodedKeySpec(keyBytes)
        val kf = KeyFactory.getInstance("RSA")
        val privateKey = kf.generatePrivate(keySpec)
        // Reconstruct public key from private key
        val rsaPriv = privateKey as java.security.interfaces.RSAPrivateCrtKey
        val pubSpec = java.security.spec.RSAPublicKeySpec(rsaPriv.modulus, rsaPriv.publicExponent)
        val publicKey = kf.generatePublic(pubSpec)
        return KeyPair(publicKey, privateKey)
    }

    // -- Certificate generation ------------------------------------------------

    // Builds a self-signed CA certificate with all extensions required by
    // Android KeyChain:
    //   - BasicConstraints (cA=true, critical)
    //   - KeyUsage (keyCertSign + cRLSign + digitalSignature, critical)
    //   - SubjectKeyIdentifier (non-critical) — required by Android KeyChain
    //   - AuthorityKeyIdentifier self-referencing (non-critical) — required by Android KeyChain
    private fun buildCaCert(keyPair: KeyPair): X509Certificate {
        val now      = Date()
        val notAfter = Date(now.time + VALIDITY_DAYS_CA.toLong() * 86_400_000L)
        val serial   = BigInteger.valueOf(SecureRandom().nextLong().and(Long.MAX_VALUE))
        val name     = X500Name(CA_SUBJECT)

        val builder = JcaX509v3CertificateBuilder(
            name, serial, now, notAfter, name, keyPair.public
        )

        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(true))

        builder.addExtension(
            Extension.keyUsage, true,
            KeyUsage(KeyUsage.keyCertSign or KeyUsage.cRLSign or KeyUsage.digitalSignature)
        )

        // These two extensions are MANDATORY for Android 7+ KeyChain acceptance
        val ski: SubjectKeyIdentifier = extUtils.createSubjectKeyIdentifier(keyPair.public)
        builder.addExtension(Extension.subjectKeyIdentifier, false, ski)

        val aki: AuthorityKeyIdentifier = extUtils.createAuthorityKeyIdentifier(keyPair.public)
        builder.addExtension(Extension.authorityKeyIdentifier, false, aki)

        val signer = JcaContentSignerBuilder(SIGN_ALGORITHM).build(keyPair.private)
        return JcaX509CertificateConverter().getCertificate(builder.build(signer))
    }

    private fun generateHostCert(
        host: String,
        caKeyPair: KeyPair,
        caCert: X509Certificate,
    ): Pair<KeyPair, X509Certificate> {
        val hostKeyPair = newRsaKeyPair()
        val cert = buildSignedCert(
            subject   = "CN=$host, O=AI CAGE, C=TN",
            san       = host,
            publicKey = hostKeyPair.public,
            issuer    = caCert,
            signerKey = caKeyPair.private,
        )
        return Pair(hostKeyPair, cert)
    }

    private fun buildSignedCert(
        subject: String,
        san: String,
        publicKey: PublicKey,
        issuer: X509Certificate,
        signerKey: PrivateKey,
    ): X509Certificate {
        val now      = Date()
        val notAfter = Date(now.time + VALIDITY_DAYS_HOST.toLong() * 86_400_000L)
        val serial   = BigInteger.valueOf(SecureRandom().nextLong().and(Long.MAX_VALUE))

        val builder = JcaX509v3CertificateBuilder(
            issuer, serial, now, notAfter, X500Name(subject), publicKey
        )

        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(false))

        builder.addExtension(
            Extension.subjectAlternativeName, false,
            GeneralNames(GeneralName(GeneralName.dNSName, san))
        )

        builder.addExtension(
            Extension.subjectKeyIdentifier, false,
            extUtils.createSubjectKeyIdentifier(publicKey)
        )

        builder.addExtension(
            Extension.authorityKeyIdentifier, false,
            extUtils.createAuthorityKeyIdentifier(issuer)
        )

        val signer = JcaContentSignerBuilder(SIGN_ALGORITHM).build(signerKey)
        return JcaX509CertificateConverter().getCertificate(builder.build(signer))
    }

    // -- Helpers ---------------------------------------------------------------

    private fun buildSslContext(
        keyPair: KeyPair,
        cert: X509Certificate,
        caCert: X509Certificate,
    ): SSLContext {
        val ks = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setKeyEntry("proxy", keyPair.private, null, arrayOf(cert, caCert))
        }
        val kmf = KeyManagerFactory
            .getInstance(KeyManagerFactory.getDefaultAlgorithm())
            .apply { init(ks, null) }
        return SSLContext.getInstance("TLS").apply {
            init(kmf.keyManagers, null, null)
        }
    }

    private fun newRsaKeyPair(): KeyPair {
        val gen = KeyPairGenerator.getInstance("RSA")
        gen.initialize(KEY_SIZE, SecureRandom())
        return gen.generateKeyPair()
    }
}
