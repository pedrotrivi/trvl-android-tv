import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { usePairStore } from "../store/pairStore";
import { useSettingsStore } from "../store/settingsStore";
import { CheckIcon, CloseIcon, QrCodeIcon } from "./Icons";

interface PairingInfo {
  url: string;
  port: number;
}

export function PairQrModal() {
  const open = usePairStore((state) => state.open);
  const secretId = usePairStore((state) => state.secretId);
  const label = usePairStore((state) => state.label);
  const closePair = usePairStore((state) => state.closePair);
  const onPairSecret = useSettingsStore((state) => state.onPairSecret);

  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open || !secretId) return;
    let cancelled = false;
    setUrl(null);
    setError(null);
    setDone(false);

    void invoke<PairingInfo>("pairing_start", { serviceId: secretId, label })
      .then((info) => {
        if (!cancelled) setUrl(info.url);
      })
      .catch((err) => {
        if (!cancelled) setError(typeof err === "string" ? err : "no pude arrancar el emparejamiento");
      });

    const unlisten = listen<string>("pair://secret", (event) => {
      if (event.payload !== secretId) return;
      void onPairSecret(secretId);
      setDone(true);
    });

    return () => {
      cancelled = true;
      void invoke("pairing_stop").catch(() => {});
      void unlisten.then((stop) => stop());
    };
  }, [open, secretId, label, onPairSecret]);

  if (!open) return null;

  return (
    <div
      data-tv-scope="pair"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 safe-top safe-bottom"
    >
      <div className="w-[min(34rem,calc(100vw-3rem))] overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b13] shadow-[0_40px_120px_rgba(0,0,0,0.8)]">
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <QrCodeIcon className="h-4 w-4 text-indigo-300" />
            <p className="text-[12px] font-semibold tracking-tight text-white">
              Conectar {label} desde el móvil
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={closePair}
            data-tv-default="true"
            className="grid h-8 w-8 place-items-center rounded-lg text-white/45 transition active:bg-white/10 active:text-white"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-5">
          {error ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <p className="text-[12.5px] leading-relaxed text-red-200/90">{error}</p>
              <p className="text-[11px] text-white/40">
                Comprueba que el TV está conectado a la red WiFi.
              </p>
            </div>
          ) : !url ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-indigo-400" />
              <p className="text-[12px] text-white/50">Preparando el código…</p>
            </div>
          ) : (
            <div className="flex items-center gap-5">
              {/* Fondo blanco para que el QR escanee bien en una pantalla oscura. */}
              <div className="shrink-0 rounded-xl bg-white p-3 shadow-[0_0_0_1px_rgba(255,255,255,0.08)]">
                <QRCodeSVG value={url} size={208} level="M" bgColor="#ffffff" fgColor="#0b0b13" />
              </div>

              <div className="min-w-0 flex-1">
                {done ? (
                  <>
                    <div className="flex items-center gap-2 text-emerald-300">
                      <span className="grid h-7 w-7 place-items-center rounded-full border border-emerald-400/30 bg-emerald-500/15">
                        <CheckIcon className="h-4 w-4" />
                      </span>
                      <p className="text-[14px] font-semibold">Conectado en el TV</p>
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-white/45">
                      La clave ya está guardada en este dispositivo. Puedes cerrar esta pantalla.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-[13px] font-medium text-white/85">
                      Escanea con la cámara del móvil
                    </p>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/45">
                      El móvil debe estar en la misma red WiFi que el TV. Se abrirá una página para
                      pegar la clave; se guarda solo aquí, sin nube.
                    </p>
                  </>
                )}

                <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                  O abre esta dirección
                </p>
                <p className="mt-1 break-all rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-[10.5px] leading-relaxed text-white/55">
                  {url}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
