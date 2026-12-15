/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Token v4 (JWT) o key v3 de TMDB. Se lee del `.env` de la raíz del repo. */
  readonly VITE_TMDB_API_KEY?: string;
  /** Alias que ya existía en el `.env`. */
  readonly TMDB_API_KEY?: string;
  /** URL o ruta de un catálogo JSON que se carga al arrancar. */
  readonly VITE_CATALOG_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/**
 * Android TV: `MainActivity` delega el botón atrás del mando a esta función.
 * Devuelve `true` si la app consumió el atrás (cerró panel/fichero o salió del
 * reproductor); `false` deja que la actividad mande la app a segundo plano.
 */
interface Window {
  __tvBack?: () => boolean;
  /** Android TV: `MainActivity` reenvía las teclas del mando (D-pad) aquí. */
  __tvKey?: (key: string) => void;
  /** Diálogo nativo de escritura. Lo registra `MainActivity` al crear la WebView. */
  TvIme?: { edit: (value: string, hint: string, password: boolean) => void };
  /** `MainActivity` manda aquí el texto del diálogo en cada cambio y al cerrarlo. */
  __tvTextInput?: (text: string) => void;
  __tvTextDone?: () => void;
}
