//! Emparejamiento por QR: un mini servidor HTTP en la red local.
//!
//! El TV levanta un servidor efímero en un puerto libre de la LAN y muestra un
//! QR con `http://<ip>:<puerto>/p/<token>`. Al escanearlo con el móvil (misma
//! WiFi) se abre una página servida por el propio TV donde se pega la API key;
//! el POST la guarda en el almacenamiento privado y emite `pair://secret` para
//! que la UI actualice el estado sin teclear con el mando.
//!
//! La app no depende de ninguna nube: el emparejamiento es solo de ida (el móvil
//! envía la clave al TV) y se corta en cuanto se cierra el diálogo.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::secrets;

static TOKEN_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Servidor de emparejamiento activo. Se guarda en `AppState::pairing` para que
/// arrancar uno nuevo cierre el anterior.
pub struct PairingServer {
    stop: Arc<AtomicBool>,
    port: u16,
    handle: Option<JoinHandle<()>>,
    url: String,
}

impl PairingServer {
    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

#[derive(Serialize)]
pub struct PairingInfo {
    pub url: String,
    pub port: u16,
}

/// IP de la LAN del dispositivo. Se deduce del socket usado para salir a
/// Internet: en una TV conectada por WiFi es la IP de esa red, que es la que
/// debe escanear el móvil. Sin ruta activa se cae a `127.0.0.1`.
fn lan_ip() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    socket.local_addr().ok().map(|addr| addr.ip().to_string())
}

fn token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let counter = TOKEN_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{nanos:x}{counter:x}")
}

/// Arranca el servidor de emparejamiento para un servicio concreto.
pub fn start(app: AppHandle, service_id: String, label: String) -> Result<PairingServer, String> {
    let listener = TcpListener::bind("0.0.0.0:0").map_err(|err| err.to_string())?;
    let port = listener.local_addr().map_err(|err| err.to_string())?.port();
    let ip = lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());
    let secret = token();
    let url = format!("http://{ip}:{port}/p/{secret}");

    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop);

    let handle = thread::Builder::new()
        .name("pairing-http".into())
        .spawn(move || accept_loop(listener, thread_stop, app, service_id, label, secret))
        .map_err(|err| err.to_string())?;

    Ok(PairingServer {
        stop,
        port,
        handle: Some(handle),
        url,
    })
}

fn accept_loop(
    listener: TcpListener,
    stop: Arc<AtomicBool>,
    app: AppHandle,
    service_id: String,
    label: String,
    secret: String,
) {
    let _ = listener.set_nonblocking(true);
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                let app = app.clone();
                let service_id = service_id.clone();
                let label = label.clone();
                let secret = secret.clone();
                thread::spawn(move || {
                    // En Windows el socket aceptado hereda el modo no bloqueante
                    // (en Linux no): se devuelve a bloqueante antes de leer.
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_nodelay(true);
                    let _ = handle_connection(stream, &secret, &service_id, &label, &app);
                });
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break,
        }
    }
}

fn handle_connection(
    mut stream: TcpStream,
    secret: &str,
    service_id: &str,
    label: &str,
    app: &AppHandle,
) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(8)))?;
    stream.set_write_timeout(Some(Duration::from_secs(8)))?;

    let Some((method, path, body)) = read_request(&mut stream) else {
        return Ok(());
    };

    let page_path = format!("/p/{secret}");
    let set_path = format!("/p/{secret}/set");

    if method == "GET" && path == page_path {
        return respond(&mut stream, 200, "OK", "text/html; charset=utf-8", &page(label, secret));
    }

    if method == "POST" && path == set_path {
        let value = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|json| json.get("value").and_then(|value| value.as_str()).map(str::to_string))
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());

        return match value {
            Some(value) => match secrets::set(app, service_id, &value) {
                Ok(()) => {
                    let _ = app.emit("pair://secret", service_id.to_string());
                    respond(&mut stream, 200, "OK", "application/json", r#"{"ok":true}"#)
                }
                Err(err) => respond(
                    &mut stream,
                    500,
                    "Internal Server Error",
                    "application/json",
                    &format!(r#"{{"ok":false,"error":"{}"}}"#, json_escape(&err)),
                ),
            },
            None => respond(
                &mut stream,
                400,
                "Bad Request",
                "application/json",
                r#"{"ok":false,"error":"falta la clave"}"#,
            ),
        };
    }

    respond(
        &mut stream,
        404,
        "Not Found",
        "application/json",
        r#"{"ok":false,"error":"no encontrado"}"#,
    )
}

fn read_request(stream: &mut TcpStream) -> Option<(String, String, String)> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    let head_end;
    loop {
        if buf.len() > 64 * 1024 {
            return None;
        }
        let read = stream.read(&mut tmp).ok()?;
        if read == 0 {
            return None;
        }
        buf.extend_from_slice(&tmp[..read]);
        if let Some(pos) = buf.windows(4).position(|window| window == b"\r\n\r\n") {
            head_end = pos + 4;
            break;
        }
    }

    let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.to_string();

    let mut content_length = 0usize;
    for line in lines {
        if let Some((key, value)) = line.split_once(':') {
            if key.trim().eq_ignore_ascii_case("content-length") {
                content_length = value.trim().parse().unwrap_or(0);
            }
        }
    }

    let mut body = buf[head_end..].to_vec();
    while body.len() < content_length {
        let read = stream.read(&mut tmp).ok()?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..read]);
    }
    Some((method, path, String::from_utf8_lossy(&body).into_owned()))
}

fn respond(
    stream: &mut TcpStream,
    code: u16,
    reason: &str,
    content_type: &str,
    body: &str,
) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

fn json_escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
}

fn html_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn page(label: &str, secret: &str) -> String {
    PAGE
        .replace("__LABEL__", &html_escape(label))
        .replace("__SECRET__", secret)
}

const PAGE: &str = r#"<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<title>Conectar __LABEL__ · TRVideos</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    padding: 24px; background: #09090f; color: #e7e7f0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  main {
    width: 100%; max-width: 380px; background: #0b0b13; border: 1px solid rgba(255,255,255,0.08);
    border-radius: 20px; padding: 28px 24px; box-shadow: 0 30px 80px rgba(0,0,0,0.6);
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; letter-spacing: -0.01em; }
  .dot { width: 10px; height: 10px; border-radius: 3px; background: linear-gradient(135deg,#6366f1,#a855f7); }
  h1 { font-size: 20px; margin: 16px 0 6px; letter-spacing: -0.02em; }
  p.sub { margin: 0 0 20px; font-size: 14px; line-height: 1.45; color: rgba(255,255,255,0.55); }
  p.sub strong { color: #fff; }
  label { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: rgba(255,255,255,0.4); margin-bottom: 8px; }
  input {
    width: 100%; height: 46px; padding: 0 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);
    background: rgba(0,0,0,0.4); color: #fff; font-size: 15px; font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    outline: none;
  }
  input:focus { border-color: rgba(129,140,248,0.55); }
  button {
    width: 100%; height: 48px; margin-top: 14px; border: none; border-radius: 12px;
    background: linear-gradient(135deg,#6366f1,#9333ea); color: #fff; font-size: 15px; font-weight: 600;
    cursor: pointer;
  }
  button:disabled { opacity: 0.55; cursor: default; }
  .msg { margin: 14px 0 0; font-size: 13px; text-align: center; color: rgba(255,255,255,0.55); min-height: 18px; }
  .msg.ok { color: #6ee7b7; }
  .msg.err { color: #fca5a5; }
  .fine { margin: 18px 0 0; font-size: 11.5px; line-height: 1.5; color: rgba(255,255,255,0.32); text-align: center; }
</style>
</head>
<body>
<main>
  <div class="brand"><span class="dot"></span>TRVideos · TV</div>
  <h1>Conectar __LABEL__</h1>
  <p class="sub">Pega aquí tu clave y se guardará <strong>solo en el TV</strong>, sin pasar por ninguna nube.</p>
  <label for="key">API key</label>
  <input id="key" type="password" placeholder="Clave o token" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus>
  <button id="send">Guardar en la TV</button>
  <p id="msg" class="msg"></p>
  <p class="fine">El móvil y el TV deben estar en la misma red WiFi.</p>
</main>
<script>
  const send = async () => {
    const input = document.getElementById('key');
    const msg = document.getElementById('msg');
    const btn = document.getElementById('send');
    const value = input.value.trim();
    if (!value) { msg.textContent = 'Escribe la clave primero'; msg.className = 'msg err'; return; }
    btn.disabled = true; btn.textContent = 'Guardando…';
    msg.textContent = ''; msg.className = 'msg';
    try {
      const res = await fetch('/p/__SECRET__/set', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        msg.textContent = 'Conectado en la TV ✓';
        msg.className = 'msg ok';
        btn.textContent = 'Listo';
      } else {
        msg.textContent = json.error || 'No se pudo guardar';
        msg.className = 'msg err';
        btn.disabled = false; btn.textContent = 'Reintentar';
      }
    } catch (err) {
      msg.textContent = 'Sin conexión con la TV';
      msg.className = 'msg err';
      btn.disabled = false; btn.textContent = 'Reintentar';
    }
  };
  document.getElementById('send').addEventListener('click', send);
  document.getElementById('key').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
</script>
</body>
</html>"#;
