package icu.ccicc.jslab.sync.data

import icu.ccicc.jslab.sync.protocol.decodeUtf8
import icu.ccicc.jslab.sync.protocol.json
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject

class CloudProxy(private val client: OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS).readTimeout(330, TimeUnit.SECONDS)
    .callTimeout(330, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build()) {

    suspend fun forward(payload: JSONObject): JSONObject {
        val urlText = payload.getString("url")
        require(urlText.toByteArray(Charsets.UTF_8).size <= MAX_URL_BYTES) { "云端 URL 过长" }
        val url = urlText.toHttpUrlOrNull() ?: throw IOException("云端 URL 无效")
        require(url.username.isEmpty() && url.password.isEmpty() && url.fragment == null) { "云端 URL 无效" }
        val method = payload.optString("method", "GET").uppercase()
        require(method in ALLOWED_METHODS) { "不支持的云端请求方式" }
        val body = payload.optString("body", "").toByteArray(Charsets.UTF_8)
        require(body.size <= MAX_BODY_BYTES) { "云端请求过大" }
        val request = Request.Builder().url(url)
        val headers = payload.optJSONObject("headers") ?: JSONObject()
        require(headers.length() <= MAX_HEADER_COUNT) { "云端请求头过多" }
        headers.keys().forEach { name ->
            val lower = name.lowercase()
            val value = headers.getString(name)
            require(
                HEADER_NAME_REGEX.matches(name) &&
                    lower !in BLOCKED_HEADERS &&
                    !lower.startsWith("proxy-") &&
                    value.toByteArray(Charsets.UTF_8).size <= MAX_HEADER_VALUE_BYTES &&
                    '\r' !in value && '\n' !in value
            ) { "云端请求头无效" }
            request.header(name, value)
        }
        val media = headers.keys().asSequence().firstOrNull { it.equals("content-type", true) }
            ?.let { headers.getString(it).toMediaTypeOrNull() }
        request.method(method, if (method == "GET" || method == "HEAD") null else body.toRequestBody(media))
        // No logging interceptor or persistent cookie jar: wearable credentials live for this call only.
        return client.newCall(request.build()).executeJson()
    }

    private suspend fun Call.executeJson(): JSONObject = suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { cancel() }
        enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (continuation.isActive) continuation.resumeWithException(IOException("云端网络请求失败"))
            }
            override fun onResponse(call: Call, response: Response) {
                try {
                    val result = response.use {
                        val output = ByteArrayOutputStream()
                        it.body?.byteStream()?.use { input ->
                            val buffer = ByteArray(8192)
                            while (true) {
                                val count = input.read(buffer)
                                if (count == -1) break
                                require(output.size() + count <= MAX_BODY_BYTES) { "云端响应过大" }
                                output.write(buffer, 0, count)
                            }
                        }
                        val responseHeaders = JSONObject()
                        it.headers.names().forEach { headerName ->
                            val lower = headerName.lowercase()
                            if (lower != "set-cookie") {
                                responseHeaders.put(lower, it.header(headerName) ?: "")
                            }
                        }
                        if (!responseHeaders.has("content-type")) {
                            responseHeaders.put("content-type", "application/octet-stream")
                        }
                        json("status" to it.code, "headers" to responseHeaders,
                            "body" to decodeUtf8(output.toByteArray()))
                    }
                    if (continuation.isActive) continuation.resume(result)
                } catch (error: Exception) {
                    if (continuation.isActive) continuation.resumeWithException(IOException("云端响应读取失败"))
                }
            }
        })
    }

    companion object {
        private const val MAX_URL_BYTES = 4096
        private const val MAX_BODY_BYTES = 4 * 1024 * 1024
        private const val MAX_HEADER_COUNT = 16
        private const val MAX_HEADER_VALUE_BYTES = 2048
        private val ALLOWED_METHODS = setOf("GET", "POST", "PUT", "DELETE", "PATCH", "HEAD")
        private val HEADER_NAME_REGEX = Regex("^[A-Za-z0-9-]+$")
        private val BLOCKED_HEADERS = setOf(
            "host", "cookie", "connection", "keep-alive", "transfer-encoding",
            "content-length", "upgrade", "te", "trailer"
        )
    }
}
