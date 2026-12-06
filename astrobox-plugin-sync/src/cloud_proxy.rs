use serde_json::{json, Map, Value};
use std::time::Duration;
use waki::{Client as HttpClient, Method as HttpMethod};

pub const MAX_CLOUD_URL_BYTES: usize = 16 * 1024;
pub const MAX_CLOUD_BODY_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_CLOUD_HEADERS: usize = 64;
pub const MAX_CLOUD_HEADER_VALUE_BYTES: usize = 16 * 1024;

fn is_http_token(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|b| b.is_ascii_graphic() && !b"()<>@,;:\\\"/[]?={}".contains(&b))
}

fn parse_http_method(raw: &str) -> Result<HttpMethod, String> {
    let upper = raw.trim().to_ascii_uppercase();
    if !is_http_token(&upper) {
        return Err("cloud proxy method is invalid".into());
    }
    Ok(match upper.as_str() {
        "GET" => HttpMethod::Get,
        "POST" => HttpMethod::Post,
        "PUT" => HttpMethod::Put,
        "DELETE" => HttpMethod::Delete,
        "PATCH" => HttpMethod::Patch,
        "HEAD" => HttpMethod::Head,
        "OPTIONS" => HttpMethod::Options,
        "CONNECT" => HttpMethod::Connect,
        "TRACE" => HttpMethod::Trace,
        _ => HttpMethod::Other(upper),
    })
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
    let method = parse_http_method(payload.get("method").and_then(Value::as_str).unwrap_or("GET"))?;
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
            if !is_http_token(name) {
                return Err("cloud proxy header is invalid".into());
            }
            let value = value.as_str().ok_or("cloud proxy header is invalid")?;
            if value.len() > MAX_CLOUD_HEADER_VALUE_BYTES
                || value.contains('\r')
                || value.contains('\n')
                || value.contains('\0')
            {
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
    let mut response_headers = Map::new();
    for (name, value) in response.headers() {
        let key = name.as_str().to_ascii_lowercase();
        let val = value.to_str().unwrap_or_default().to_string();
        match response_headers.get_mut(&key) {
            Some(Value::String(existing)) => {
                existing.push_str(", ");
                existing.push_str(&val);
            }
            _ => {
                response_headers.insert(key, Value::String(val));
            }
        }
    }
    if !response_headers.contains_key("content-type") {
        response_headers.insert(
            "content-type".to_string(),
            Value::String("application/octet-stream".to_string()),
        );
    }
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
        "headers": Value::Object(response_headers),
        "body": body,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_proxy_allows_arbitrary_headers_methods_and_keeps_resource_caps() {
        let url = "https://user:pass@example.test/api/custom#frag";
        let request = json!({
            "url": url,
            "method": "OPTIONS",
            "headers": {
                "Cookie": "sid=123",
                "Host": "override.test",
                "X-Custom-Token": "abc",
                "Accept": "application/json"
            },
            "body": "x".repeat(128 * 1024)
        });
        assert!(cloud_proxy_request(&request).is_ok());
        assert!(cloud_proxy_request(&json!({ "url": url, "method": "PROPFIND" })).is_ok());
        assert!(cloud_proxy_request(&json!({ "url": url, "headers": { "X-Bad": "a\r\nb" } })).is_err());
        assert!(cloud_proxy_request(&json!({ "url": url, "body": "x".repeat(MAX_CLOUD_BODY_BYTES + 1) })).is_err());
    }
}
