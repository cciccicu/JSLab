package icu.ccicc.jslab.sync.data

import icu.ccicc.jslab.sync.protocol.json
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test

class CloudProxyTest {
    @Test fun `forwards old device request and preserves raw status headers and JSON text`() = runTest {
        MockWebServer().use { server ->
            val body = "{\"runtimeContract\":{\"version\":2},\"source\":\"你好🌏\"}"
            server.enqueue(MockResponse().setResponseCode(403).setHeader("Content-Type", "application/json").setBody(body))
            val response = CloudProxy().forward(json("url" to server.url("/jslab-cloud/api/cloud/device/scripts").toString(),
                "method" to "POST", "headers" to json("Authorization" to "Bearer only-for-this-request", "Content-Type" to "application/json"),
                "body" to "{\"name\":\"中文.js\"}"))
            assertEquals(403, response.getInt("status"))
            assertEquals(body, response.getString("body"))
            assertEquals("application/json", response.getJSONObject("headers").getString("content-type"))
            val sent = server.takeRequest()
            assertEquals("POST", sent.method)
            assertEquals("Bearer only-for-this-request", sent.getHeader("Authorization"))
            assertEquals("{\"name\":\"中文.js\"}", sent.body.readUtf8())
        }
    }

    @Test fun `relaxed proxy supports custom headers, PATCH, and unified 4 MiB body cap`() = runTest {
        val proxy = CloudProxy()
        MockWebServer().use { server ->
            val large = "中".repeat(70_000)
            server.enqueue(MockResponse().setBody(large))
            val response = proxy.forward(json(
                "url" to server.url("/api/custom/endpoint").toString(),
                "method" to "PATCH",
                "headers" to json("X-Custom-Header" to "ok", "Accept" to "application/json"),
                "body" to large
            ))
            assertEquals(large, response.getString("body"))
            val sent = server.takeRequest()
            assertEquals("PATCH", sent.method)
            assertEquals("ok", sent.getHeader("X-Custom-Header"))
            val tooLarge = "x".repeat(4 * 1024 * 1024 + 1)
            assertTrue(runCatching { proxy.forward(json("url" to server.url("/api/custom").toString(), "method" to "POST", "body" to tooLarge)) }.isFailure)
        }
    }

    @Test fun `proxy forwards cookies, custom headers, arbitrary methods, userinfo URLs, and keeps resource caps`() = runTest {
        MockWebServer().use { server ->
            val proxy = CloudProxy()
            server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "https://example.invalid/private"))
            assertEquals(302, proxy.forward(json("url" to server.url("/api/cloud/device/scripts").toString(),
                "headers" to json("Authorization" to "Bearer secret"))).getInt("status"))
            server.takeRequest()
            assertEquals(1, server.requestCount)

            server.enqueue(MockResponse().setHeader("Set-Cookie", "sid=456; Path=/").setBody("ok"))
            val urlWithAuth = server.url("/custom#frag").newBuilder().username("u").password("p").build().toString()
            val resp = proxy.forward(json(
                "url" to urlWithAuth,
                "method" to "OPTIONS",
                "headers" to json("Cookie" to "a=1", "Host" to "override.test")
            ))
            assertEquals(200, resp.getInt("status"))
            assertEquals("sid=456; Path=/", resp.getJSONObject("headers").getString("set-cookie"))
            val req = server.takeRequest()
            assertEquals("OPTIONS", req.method)
            assertEquals("a=1", req.getHeader("Cookie"))
            assertEquals("override.test", req.getHeader("Host"))

            // Invalid header control characters and oversize payloads are still rejected
            assertTrue(runCatching { proxy.forward(json("url" to server.url("/").toString(), "headers" to json("X-Bad" to "a\r\nb"))) }.isFailure)
            server.enqueue(MockResponse().setBody("{}"))
            proxy.forward(json("url" to server.url("/").toString()))
            assertNull(server.takeRequest().getHeader("Authorization"))
        }
    }
}
