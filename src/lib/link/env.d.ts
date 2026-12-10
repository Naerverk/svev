/// <reference types="vite/client" />

// Byggetids-variabler for koblingen mellom klang og spor (se config.ts).
interface ImportMetaEnv {
  /** Full URL til klang (f.eks. https://klang.example.no/). Tom → relativ '../klang/'. */
  readonly VITE_KLANG_URL?: string;
  /** Full URL til spor (f.eks. https://spor.example.no/). Tom → relativ '../spor/'. */
  readonly VITE_SPOR_URL?: string;
}
