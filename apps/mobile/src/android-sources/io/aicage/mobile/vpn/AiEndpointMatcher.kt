// Copyright (c) 2026 Frikha, Tunisia. All rights reserved.
// AI CAGE Mobile -- AI Endpoint Matcher
// Licensed under Business Source License 1.1

package io.aicage.mobile.vpn

// AiEndpointMatcher -- Kotlin mirror of packages/core/src/shadowAiList.ts
// This list MUST stay in sync with the TypeScript source.
// SECURITY: This class performs hostname matching only. No network calls.

class AiEndpointMatcher {

    private val exactHosts: Set<String> = setOf(
        // -- OpenAI
        "api.openai.com",
        "chat.openai.com",
        "chatgpt.com",
        // -- Anthropic
        "api.anthropic.com",
        "claude.ai",
        // -- Google
        "generativelanguage.googleapis.com",
        "gemini.google.com",
        "us-central1-aiplatform.googleapis.com",
        "aiplatform.googleapis.com",
        "cloudaicompanion.googleapis.com",
        "vertexai.googleapis.com",
        // -- Microsoft
        "copilot.microsoft.com",
        "sydney.bing.com",
        // -- Mistral
        "api.mistral.ai",
        // -- Groq
        "api.groq.com",
        // -- Perplexity
        "api.perplexity.ai",
        "www.perplexity.ai",
        // -- DeepSeek
        "api.deepseek.com",
        "chat.deepseek.com",
        // -- xAI / Grok
        "api.x.ai",
        "grok.x.ai",
        "grok.com",
        // -- Meta AI
        "www.meta.ai",
        "meta.ai",
        "llama-api.meta.com",
        "api.llama-api.com",
        // -- Cohere
        "api.cohere.ai",
        // -- Together AI
        "api.together.xyz",
        "api.together.ai",
        // -- Replicate
        "api.replicate.com",
        // -- Dev tools
        "copilot-proxy.githubusercontent.com",
        "api.githubcopilot.com",
        "api2.cursor.sh",
        "server.codeium.com",
        "api.tabnine.com",
        // -- Infrastructure
        "api.smith.langchain.com",
        "eu.api.smith.langchain.com",
        "oai.hconeai.com",
        "api.helicone.ai",
        "api.portkey.ai",
        "openrouter.ai",
        "api.openrouter.ai",
        "api-inference.huggingface.co",
        // -- SaaS embedded AI
        "capi.grammarly.com",
        "extension-api.grammarly.com",
        "api.jasper.ai",
        "api.writesonic.com",
        // -- Meeting / Transcription
        "otter.ai",
        "api.otter.ai",
        "fireflies.ai",
        "api.fireflies.ai",
        "read.ai",
        "api.read.ai",
        "tldv.io",
        "api.tldv.io",
        "api.fathom.video",
    )

    private val suffixPatterns: List<String> = listOf(
        ".openai.azure.com",
        "-aiplatform.googleapis.com",
        ".inference.ml.azure.com",
        ".api.cognitive.microsoft.com",
        ".salesforce.com",
        ".zendesk.com",
        ".atlassian.net",
        ".atlassian.com",
        "bedrock.amazonaws.com",
        "bedrock-runtime.",
    )

    // Returns true if the hostname+path combination is a known AI endpoint.
    // path defaults to "" for callers that only pass hostname.
    fun isAiEndpoint(hostname: String, path: String = ""): Boolean {
        val h = hostname.lowercase().trimEnd('.')

        if (h in exactHosts) return true

        for (suffix in suffixPatterns) {
            if (h.endsWith(suffix) || h.contains(suffix)) return true
        }

        // fathom.video: only /api/ paths are AI traffic
        if (h == "fathom.video" && path.startsWith("/api/")) return true

        return false
    }
}
