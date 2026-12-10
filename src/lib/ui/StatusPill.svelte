<script lang="ts" module>
  export type PillTone = 'ok' | 'off' | 'busy' | 'live' | 'hold' | 'warn';
</script>

<script lang="ts">
  // Felles statusbrikke for klang og spor: kobling, lyd/LIVE og advarsler.
  //  ok   – grønn (f.eks. «Koblet til spor»)
  //  off  – grå («Ikke koblet», «Lyd av», «Venter»)
  //  busy – gul prikk («Kobler …»)
  //  live – rød pulserende prikk («LIVE»)
  //  hold – mørk («HOLD»)
  //  warn – oransje («Master dempet»)

  interface Props {
    tone: PillTone;
    text: string;
    /** Tilgjengelig navn når teksten alene er for kort (f.eks. «LIVE»). */
    label?: string;
    title?: string;
    /** Kunngjør endringer for skjermlesere (role=status). */
    live?: boolean;
  }

  let { tone, text, label, title, live = true }: Props = $props();
</script>

<span
  class="pill {tone}"
  role={live ? 'status' : undefined}
  aria-live={live ? 'polite' : undefined}
  aria-label={label}
  {title}
>
  <span class="led" aria-hidden="true"></span>{text}
</span>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 14px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
    background: var(--surface-sunken);
    color: var(--text-2);
  }
  .led {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    background: var(--muted-2);
  }
  .ok {
    background: var(--ok-bg);
    color: var(--text);
  }
  .ok .led {
    background: var(--ok);
  }
  .busy .led {
    background: var(--solo);
  }
  .live {
    background: #fde2e2;
    color: #991b1b;
    font-weight: 600;
    letter-spacing: 0.5px;
  }
  .live .led {
    background: var(--danger);
    animation: pulse 1.6s ease-in-out infinite;
  }
  .hold {
    background: var(--text);
    color: #fff;
    font-weight: 600;
    letter-spacing: 0.5px;
  }
  .hold .led {
    background: #fff;
    border-radius: 1px;
  }
  .warn {
    background: #ffedd5;
    color: #9a3412;
  }
  .warn .led {
    background: #ea580c;
  }
  @keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .live .led {
      animation: none;
    }
  }
  @media (max-width: 1099px) {
    .pill {
      height: 36px;
      padding: 0 10px;
      gap: 7px;
      font-size: 13px;
    }
  }
</style>
