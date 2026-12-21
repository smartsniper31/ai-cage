// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- Local Certificate Manager
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

import android.util.Log
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.GeneralName
import org.bouncycastle.asn1.x509.GeneralNames
import org.bouncycastle.asn1.x509.KeyUsage
import org.bouncycastle.cert.X509v3CertificateBuilder
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.math.BigInteger
import java.security.*
import java.security.cert.X509Certificate
import java.util.*
import javax.net.ssl.*

// LocalCertManager -- generates and manages the on-device self-signed CA.
//
// SECURITY CONTRACT:
//   - The CA private key lives only in memory for the lifetime of the VPN
//     service process. It is NEVER written to disk and NEVER exported.
//   - The CA certificate is used ONLY to sign per-host certificates for
//     known AI endpoints.
//   - The user must manually install the CA cert via Android Settings.
//   - Certificates are generated with BouncyCastle (bcpkix-jdk18on:1.78.1).
//   - CA validity: 10 years. Per-host validity: 1 year.
//   - Per-host SSLContexts are cached in memory.
//
// DEPENDENCIES (android/app/build.gradle):
//   implementation("org.bouncycastle:bcpkix-jdk18on:1.78.1")
//   implementation("org.bouncycastle:bcprov-jdk18on:1.78.1")
class LocalCertManager {

    companion object {
        private const val TAG             = "AiCageCertManager"
        private const val KEY_SIZE        = 2048
        private const val SIGN_ALGORITHM  = "SHA256WithRSAEncryption"
        private const val VALIDITY_DAYS_CA   = 3650
        private const val VALIDITY_DAYS_HOST = 365
    }

    private val hostContextCache = mutableMapOf<String, SSLContext>()

    private val caPair: Pair<KeyPair, X509Certificate> by lazy { generateCa() }

    // -- Public API ------------------------------------------------------------

    // Returns an SSLContext in server mode for the given host, backed by a
    // certificate signed by our local CA. Used by LocalMitmProxy.mitmHttps.
    fun getSslContextForHost(host: String): SSLContext {
        return hostContextCache.getOrPut(host) {
            val (caKeyPair, caCert) = caPair
            val (hostKeyPair, hostCert) = generateHostCert(host, caKeyPair, caCert)
            buildSslContext(hostKeyPair, hostCert, caCert)
        }
    }

    // Returns KeyManagers for the given host.
    // Called by LocalMitmProxy.mitmHttps when constructing the per-connection SSLContext.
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

    // Returns the DER-encoded CA certificate bytes.
    // Used by CageVpnModule.installCaCert to open the Android cert installer.
    fun getCaCertDer(): ByteArray = caPair.second.encoded

    // -- Certificate generation ------------------------------------------------

    private fun generateCa(): Pair<KeyPair, X509Certificate> {
        Log.i(TAG, "Generating on-device CA keypair (RSA-$KEY_SIZE, software key)")
        val keyPair = newRsaKeyPair()
        val cert = buildSelfSignedCert(
            subject   = "CN=AI CAGE Local CA, O=AI CAGE, C=TN",
            keyPair   = keyPair,
            validDays = VALIDITY_DAYS_CA,
            isCA      = true,
        )
        Log.i(TAG, "Local CA ready -- serial ${cert.serialNumber}")
        return Pair(keyPair, cert)
    }

    private fun generateHostCert(
        host: String,
        caKeyPair: KeyPair,
        caCert: X509Certificate,
    ): Pair<KeyPair, X509Certificate> {
        val hostKeyPair = newRsaKeyPair()
        val cert = buildSignedCert(
            subject   = "CN=$host, O=AI CAGE Local Proxy, C=TN",
            san       = host,
            publicKey = hostKeyPair.public,
            issuer    = caCert,
            signerKey = caKeyPair.private,
            validDays = VALIDITY_DAYS_HOST,
        )
        return Pair(hostKeyPair, cert)
    }

    // -- BouncyCastle implementations ------------------------------------------

    // Builds a self-signed X.509 v3 certificate using BouncyCastle.
    // Extensions: BasicConstraints(cA=true, pathLen=0), KeyUsage(keyCertSign+cRLSign)
    private fun buildSelfSignedCert(
        subject: String,
        keyPair: KeyPair,
        validDays: Int,
        isCA: Boolean,
    ): X509Certificate {
        val now      = Date()
        val notAfter = Date(now.time + validDays.toLong() * 86_400_000L)
        val serial   = BigInteger.valueOf(SecureRandom().nextLong().and(Long.MAX_VALUE))

        val x500Name = X500Name(subject)

        val builder = JcaX509v3CertificateBuilder(
            x500Name,
            serial,
            now,
            notAfter,
            x500Name,
            keyPair.public,
        )

        builder.addExtension(
            Extension.basicConstraints,
            true,
            BasicConstraints(isCA),
        )

        if (isCA) {
            builder.addExtension(
                Extension.keyUsage,
                true,
                KeyUsage(KeyUsage.keyCertSign or KeyUsage.cRLSign),
            )
        }

        val signer = JcaContentSignerBuilder(SIGN_ALGORITHM).build(keyPair.private)
        return JcaX509CertificateConverter().getCertificate(builder.build(signer))
    }

    // Builds an end-entity X.509 v3 certificate signed by the given issuer.
    // Extensions: BasicConstraints(cA=false), SubjectAlternativeName(dNSName=san)
    private fun buildSignedCert(
        subject: String,
        san: String,
        publicKey: PublicKey,
        issuer: X509Certificate,
        signerKey: PrivateKey,
        validDays: Int,
    ): X509Certificate {
        val now      = Date()
        val notAfter = Date(now.time + validDays.toLong() * 86_400_000L)
        val serial   = BigInteger.valueOf(SecureRandom().nextLong().and(Long.MAX_VALUE))

        val builder = JcaX509v3CertificateBuilder(
            issuer,
            serial,
            now,
            notAfter,
            X500Name(subject),
            publicKey,
        )

        builder.addExtension(
            Extension.basicConstraints,
            true,
            BasicConstraints(false),
        )

        val sanExtension = GeneralNames(
            GeneralName(GeneralName.dNSName, san),
        )
        builder.addExtension(
            Extension.subjectAlternativeName,
            false,
            sanExtension,
        )

        val signer = JcaContentSignerBuilder(SIGN_ALGORITHM).build(signerKey)
        return JcaX509CertificateConverter().getCertificate(builder.build(signer))
    }

    // -- Helper: SSLContext from keypair + cert chain --------------------------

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

    // -- Helper: RSA keypair ---------------------------------------------------

    private fun newRsaKeyPair(): KeyPair {
        val gen = KeyPairGenerator.getInstance("RSA")
        gen.initialize(KEY_SIZE, SecureRandom())
        return gen.generateKeyPair()
    }
}
