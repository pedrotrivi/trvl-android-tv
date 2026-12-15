import { create } from "zustand";
import type { SecretId } from "./settingsStore";

interface PairState {
  open: boolean;
  secretId: SecretId | null;
  label: string;
  openPair: (secretId: SecretId, label: string) => void;
  closePair: () => void;
}

/** Diálogo de emparejamiento QR (un servicio a la vez). */
export const usePairStore = create<PairState>((set) => ({
  open: false,
  secretId: null,
  label: "",
  openPair: (secretId, label) => set({ open: true, secretId, label }),
  closePair: () => set({ open: false, secretId: null, label: "" }),
}));
