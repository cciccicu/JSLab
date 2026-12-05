use serde_json::{json, Value};
use std::time::Duration;
use waki::{Client as HttpClient, Method as HttpMethod};

pub const MAX_CLOUD_URL_BYTES: usize = 4 * 1024;
pub const MAX_CLOUD_BODY_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_CLOUD_HEADERS: usize = 16;
pub const MAX_CLOUD_HEADER_VALUE_BYTES: usize = 2 * 1024;

fn cloud_proxy_header_allowed(name: &str) -> bool {
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    if lower.starts_with("proxy-") {
        return false;
    }
    !matches!(
        lower.as_str(),
        "host"
            | "cookie"
            | "connection"
            | "keep-alive"
            | "transfer-encoding"
            | "content-length"
            | "upgrade"
            | "te"
            | "trailer"
    )
}

pub fn cloud_proxy_request(
    payload: &Value,
) -> Result<(HttpMethod, String, Vec<(String, String)>, Vec<u8>), String> {
    let url = payload
        .get("url")
        .and_then(Value::as_str)
        .ok_or("cloud proxy request is missing url")?;
    if url.len() > MAX_CLOUD_URL_BYTES || !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("cloud proxy URL is invalid".into());
    }
    let method = match payload
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or("GET")
        .to_ascii_uppercase()
        .as_str()
    {
        "GET" => HttpMethod::Get,
        "POST" => HttpMethod::Post,
        "PUT" => HttpMethod::Put,
        "DELETE" => HttpMethod::Delete,
        "PATCH" => HttpMethod::Patch,
        "HEAD" => HttpMethod::Head,
        _ => return Err("cloud proxy method is not permitted".into()),
    };
    let body = payload
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .as_bytes()
        .to_vec();
    if body.len() > MAX_CLOUD_BODY_BYTES {
        return Err("cloud proxy request body is too large".into());
    }
    let mut headers = Vec::new();
    if let Some(values) = payload.get("headers").and_then(Value::as_object) {
        if values.len() > MAX_CLOUD_HEADERS {
            return Err("cloud proxy has too many headers".into());
        }
        for (name, value) in values {
            if !cloud_proxy_header_allowed(name) {
                return Err("cloud proxy header is not permitted".into());
            }
            let value = value.as_str().ok_or("cloud proxy header is invalid")?;
            if value.len() > MAX_CLOUD_HEADER_VALUE_BYTES || value.contains('\r') || value.contains('\n') {
                return Err("cloud proxy header is invalid".into());
            }
            headers.push((name.clone(), value.to_string()));
        }
    }
    Ok((method, url.to_string(), headers, body))
}

pub fn forward_cloud_request(payload: &Value) -> Result<Value, String> {
    let (method, url, headers, body) = cloud_proxy_request(payload)?;
    let mut request = HttpClient::new().request(method, &url);
    for (name, value) in headers {
        let header_name = waki::header::HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| "cloud proxy header is invalid".to_string())?;
        request = request.header(header_name, value);
    }
    let response = request
        .body(body)
        .connect_timeout(Duration::from_secs(10))
        .send()
        .map_err(|_| "cloud proxy network request failed".to_string())?;
    let status = response.status_code();
    let content_type = response
        .header("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let mut body = Vec::new();
    while let Some(mut chunk) = response
        .chunk(8 * 1024)
        .map_err(|_| "cloud proxy response read failed".to_string())?
    {
        if body.len() + chunk.len() > MAX_CLOUD_BODY_BYTES {
            return Err("cloud proxy response is too large".into());
        }
        body.append(&mut chunk);
    }
    let body = String::from_utf8(body).map_err(|_| "cloud proxy response is not UTF-8".to_string())?;
    Ok(json!({
        "status": status,
        "headers": { "content-type": content_type },
        "body": body,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_proxy_accepts_relaxed_headers_methods_and_bodies() {
        let url = "https://example.test/api/custom";
        let request = json!({
            "url": url,
            "method": "PATCH",
            "headers": { "X-Custom-Token": "abc", "Accept": "application/json" },
            "body": "x".repeat(128 * 1024)
        });
        assert!(cloud_proxy_request(&request).is_ok());
        assert!(cloud_proxy_request(&json!({ "url": url, "headers": { "Cookie": "a=1" } })).is_err());
        assert!(cloud_proxy_request(&json!({ "url": url, "headers": { "Host": "evil.test" } })).is_err());
        assert!(cloud_proxy_request(&json!({ "url": url, "body": "x".repeat(MAX_CLOUD_BODY_BYTES + 1) })).is_err());
    }
}
