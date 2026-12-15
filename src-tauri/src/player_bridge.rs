//! Interfaz del reproductor nativo AndroidX Media3 / ExoPlayer.
//!
//! Esta es la **única frontera** entre el frontend (React) y el reproductor.
//! Los comandos llegan del webview, Rust los traduce a llamadas del plugin
//! Kotlin (`Media3PlayerPlugin`, ver `media3.rs`) y el estado vuelve al webview
//! como eventos.
//!
//! ## Contrato de comandos (frontend → backend)
//!
//! - `player_load`            · carga en Media3 una URL https del CDN, o la del proxy si es http
//! - `player_load_magnet`     · resuelve el magnet con el Debrid activo y carga
//! - `player_toggle_pause`    · alterna play/pausa
//! - `player_seek`            · salta a una posición (segundos)
//! - `player_set_audio_track` · selecciona una pista de audio por `id`
//! - `player_set_subtitle_track` · selecciona una pista de subtítulos por `id`
//! - `player_set_volume`      · 0..150
//! - `player_set_mute`        · booleano
//! - `player_set_speed`       · 0.25..4
//! - `player_set_sub_delay`   · segundos (-30..30)
//! - `player_set_resize`      · `fit` / `zoom` / `fill`
//! - `player_set_audio_output` · `pcm` (la tele decodifica), `bitstream` o `stereo`
//! - `player_stop`            · suelta el reproductor y el proxy
//! - `player_recover_stream`  · pide un enlace Debrid nuevo y sigue en el mismo punto
//!
//! ## Contrato de eventos (backend → frontend)
//!
//! - `player://tick`   · `PlayerTick` (posición, duración, pausa, búfer…)
//! - `player://tracks` · `Vec<MediaTrack>` (pistas de audio y subtítulos)
//! - `player://error`  · `String`
//! - `player://status` · `String` (avisos efímeros)
//!
//! Las estructuras `PlayerTick` y `MediaTrack` de aquí documentan los campos que
//! produce el plugin Kotlin; deben coincidir con `src/lib/playerBridge.ts`.

use serde::Serialize;
use serde_json::json;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// De dónde salió el enlace que se está reproduciendo. Con esto se pide otro
/// al mismo Debrid cuando el CDN responde 403, 404, 410, 429 o 5xx.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceOrigin {
    Magnet {
        info_hash: String,
        /// Índice de archivo dentro del torrent, si el origen lo trae.
        #[allow(dead_code)]
        file_idx: Option<u32>,
        season: Option<u32>,
        episode: Option<u32>,
    },
    HosterUrl {
        url: String,
    },
}

/// Contexto del vídeo en curso. `retry_count` vuelve a 0 cuando la reproducción
/// avanza más de 30 s sin un error nuevo.
#[derive(Debug, Clone)]
pub struct ActiveSourceContext {
    pub origin: SourceOrigin,
    pub retry_count: u8,
    pub last_retry_at: Option<Instant>,
    /// Posición en el momento del último reintento. Sirve para saber si el
    /// vídeo de verdad avanzó.
    pub stable_position_ms: u64,
    /// URL que se entregó al reproductor (la del CDN, no la del proxy).
    pub playback_url: String,
}

impl ActiveSourceContext {
    pub fn magnet(
        info_hash: impl Into<String>,
        file_idx: Option<u32>,
        season: Option<u32>,
        episode: Option<u32>,
        playback_url: impl Into<String>,
    ) -> Self {
        Self {
            origin: SourceOrigin::Magnet {
                info_hash: info_hash.into(),
                file_idx,
                season,
                episode,
            },
            retry_count: 0,
            last_retry_at: None,
            stable_position_ms: 0,
            playback_url: playback_url.into(),
        }
    }

    pub fn hoster(url: impl Into<String>, playback_url: impl Into<String>) -> Self {
        Self {
            origin: SourceOrigin::HosterUrl { url: url.into() },
            retry_count: 0,
            last_retry_at: None,
            stable_position_ms: 0,
            playback_url: playback_url.into(),
        }
    }
}

/// Si desde el último fallo el vídeo avanzó y pasaron 30 s, el cupo de
/// reintentos vuelve a empezar.
pub fn note_stable_playback(ctx: &mut ActiveSourceContext, position_ms: u64, now: Instant) {
    let Some(retried_at) = ctx.last_retry_at else {
        ctx.stable_position_ms = position_ms;
        return;
    };
    let elapsed = now.saturating_duration_since(retried_at);
    if elapsed >= Duration::from_secs(30) && position_ms > ctx.stable_position_ms {
        ctx.retry_count = 0;
        ctx.last_retry_at = None;
        ctx.stable_position_ms = position_ms;
    }
}

/// Comprueba el cupo, lo incrementa y marca el instante. Como mucho dos
/// renovaciones seguidas; la tercera devuelve `MAX_RETRIES_EXCEEDED`.
pub fn begin_retry(
    ctx: &mut ActiveSourceContext,
    position_ms: u64,
    now: Instant,
) -> Result<(), &'static str> {
    note_stable_playback(ctx, position_ms, now);
    if ctx.retry_count >= 2 {
        return Err("MAX_RETRIES_EXCEEDED");
    }
    ctx.retry_count += 1;
    ctx.last_retry_at = Some(now);
    ctx.stable_position_ms = position_ms;
    Ok(())
}

/// Un "tick" del reproductor nativo. Es el payload de `player://tick`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct PlayerTick {
    pub time_pos: f64,
    pub duration: f64,
    pub paused: bool,
    pub buffer_percent: f64,
    pub fps: f64,
    pub dropped_frames: u64,
    pub cache_seconds: f64,
    pub hwdec: String,
    pub volume: f64,
    pub muted: bool,
    pub speed: f64,
    pub sub_delay: f64,
    pub filename: String,
    pub media_title: String,
    pub video_height: u32,
    pub video_gamma: String,
    pub audio_codec: String,
    pub audio_lang: String,
    /// Ya formateado para el OSD (`2.0`, `5.1`, `7.1`).
    pub audio_channels: String,
    /// Canales reales del flujo seleccionado (2, 6, 8).
    pub audio_channel_count: u32,
    /// `pcm`, `bitstream` o `stereo`, para que el OSD avise de la ruta elegida.
    pub audio_output: String,
    pub subtitle_lang: String,
    /// `fit` (barras) o `zoom` (llena la pantalla recortando).
    pub resize_mode: String,
}

/// Una pista de audio o subtítulos. Es el payload de `player://tracks`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct MediaTrack {
    pub id: i64,
    pub kind: String,
    /// Códec corto en audio (`AC3`, `EAC3`, `DTS`, `TrueHD`, `AAC`…).
    pub codec: String,
    pub lang: String,
    pub title: String,
    pub selected: bool,
    /// Canales reales del flujo: 2, 6 u 8.
    pub channels: u32,
    /// El mismo dato ya formateado (`2.0`, `5.1`, `7.1`).
    pub channel_layout: String,
    pub forced: bool,
    pub is_default: bool,
}

/// Salida de audio elegida en Ajustes → Reproducción (`pcm`, `bitstream` o `stereo`).
fn preferred_audio_output(app: &AppHandle) -> String {
    app.try_state::<crate::AppState>()
        .and_then(|state| state.settings.lock().ok().map(|slot| slot.player.audio_output.clone()))
        .unwrap_or_else(|| crate::settings::DEFAULT_AUDIO_OUTPUT.to_string())
}

/// Carga una URL en el reproductor nativo y arranca la publicación de ticks.
///
/// El plugin responde desde el hilo de UI: por eso la llamada es asíncrona y
/// nunca bloquea el hilo que la espera. La salida de audio viaja con la orden
/// para que el primer `DefaultAudioSink` ya nazca con la configuración buena.
pub async fn load_file(app: &AppHandle, url: &str, title: Option<&str>) -> Result<(), String> {
    crate::media3::call_async(
        app,
        "load",
        json!({ "url": url, "title": title, "audioOutput": preferred_audio_output(app) }),
    )
    .await?;
    crate::media3::start_polling(app);
    Ok(())
}

#[tauri::command]
pub async fn player_toggle_pause(app: AppHandle) -> Result<(), String> {
    crate::media3::call_async(&app, "togglePause", json!({}))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_seek(app: AppHandle, seconds: f64) -> Result<(), String> {
    if !seconds.is_finite() || seconds < 0.0 {
        return Err("posición inválida".into());
    }
    crate::media3::call_async(&app, "seek", json!({ "seconds": seconds }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_audio_track(app: AppHandle, id: i64) -> Result<(), String> {
    crate::media3::call_async(&app, "setAudioTrack", json!({ "id": id }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_subtitle_track(app: AppHandle, id: i64) -> Result<(), String> {
    crate::media3::call_async(&app, "setSubtitleTrack", json!({ "id": id }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_volume(app: AppHandle, volume: f64) -> Result<(), String> {
    crate::media3::call_async(&app, "setVolume", json!({ "volume": volume }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_mute(app: AppHandle, muted: bool) -> Result<(), String> {
    crate::media3::call_async(&app, "setMute", json!({ "muted": muted }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_speed(app: AppHandle, speed: f64) -> Result<(), String> {
    if !speed.is_finite() || !(0.25..=4.0).contains(&speed) {
        return Err("velocidad fuera de rango (0,25×–4×)".into());
    }
    crate::media3::call_async(&app, "setSpeed", json!({ "speed": speed }))
        .await
        .map(|_| ())
}

#[tauri::command]
pub async fn player_set_sub_delay(app: AppHandle, delay: f64) -> Result<(), String> {
    if !delay.is_finite() || !(-30.0..=30.0).contains(&delay) {
        return Err("desfase de subtítulos fuera de rango (−30 s a +30 s)".into());
    }
    crate::media3::call_async(&app, "setSubDelay", json!({ "delay": delay }))
        .await
        .map(|_| ())
}

/// Encaje del vídeo en pantalla: `fit` deja barras para no recortar, `zoom`
/// llena la pantalla recortando los bordes.
#[tauri::command]
pub async fn player_set_resize(app: AppHandle, mode: String) -> Result<(), String> {
    let mode = mode.trim().to_lowercase();
    if !matches!(mode.as_str(), "fit" | "zoom" | "fill") {
        return Err(format!("encaje desconocido: {mode}"));
    }
    crate::media3::call_async(&app, "setResize", json!({ "mode": mode }))
        .await
        .map(|_| ())
}

/// Salida de audio: `pcm` decodifica en la tele (Dolby/DTS → PCM, lo que suena
/// siempre por HDMI ARC), `bitstream` manda el flujo comprimido a la barra y
/// `auto` manda Dolby comprimido (5.1 por ARC) y decodifica el resto, y
/// `stereo` fuerza la mezcla a 2.0. Si hay un vídeo en curso, el plugin lo
/// reabre en el mismo punto para aplicar el cambio sin salir de la reproducción.
#[tauri::command]
pub async fn player_set_audio_output(app: AppHandle, mode: String) -> Result<(), String> {
    let mode = mode.trim().to_lowercase();
    if !matches!(mode.as_str(), "pcm" | "auto" | "bitstream" | "stereo") {
        return Err(format!("salida de audio desconocida: {mode}"));
    }
    crate::media3::call_async(&app, "setAudioOutput", json!({ "mode": mode }))
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::{begin_retry, note_stable_playback, ActiveSourceContext};
    use std::time::{Duration, Instant};

    fn sample() -> ActiveSourceContext {
        ActiveSourceContext::magnet("abc", Some(2), Some(1), Some(3), "https://cdn/a")
    }

    #[test]
    fn el_cupo_de_reintentos_corta_al_tercero() {
        let mut ctx = sample();
        let now = Instant::now();
        begin_retry(&mut ctx, 1_000, now).unwrap();
        begin_retry(&mut ctx, 1_000, now).unwrap();
        assert_eq!(ctx.retry_count, 2);
        assert_eq!(
            begin_retry(&mut ctx, 1_000, now).unwrap_err(),
            "MAX_RETRIES_EXCEEDED"
        );
        assert_eq!(ctx.retry_count, 2);
    }

    #[test]
    fn treinta_segundos_de_reproduccion_estable_reinician_el_cupo() {
        let mut ctx = sample();
        let start = Instant::now();
        begin_retry(&mut ctx, 5_000, start).unwrap();
        begin_retry(&mut ctx, 5_000, start).unwrap();
        assert_eq!(ctx.retry_count, 2);

        // Aún no ha pasado el margen: el cupo sigue agotado.
        note_stable_playback(&mut ctx, 20_000, start + Duration::from_secs(29));
        assert_eq!(ctx.retry_count, 2);
        assert!(begin_retry(&mut ctx, 20_000, start + Duration::from_secs(29)).is_err());

        // El vídeo avanzó y ya hay 30 s desde el fallo: se puede renovar otra vez.
        let later = start + Duration::from_secs(31);
        note_stable_playback(&mut ctx, 40_000, later);
        assert_eq!(ctx.retry_count, 0);
        assert!(ctx.last_retry_at.is_none());
        begin_retry(&mut ctx, 40_000, later).unwrap();
        assert_eq!(ctx.retry_count, 1);
    }
}
