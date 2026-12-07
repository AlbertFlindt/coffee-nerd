<script lang="ts">
  // A gear kind's line icon: on the Gear page's sections and in "Add gear".
  import type { GearKind } from '../domain/gear-section';

  let { kind, size = 22 }: { kind: GearKind; size?: number } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if kind === 'machine'}
    <rect x="4" y="3" width="16" height="7" rx="1.5" /><path
      d="M8 10v3M16 10v3M7 13h10v2a5 5 0 0 1-10 0z"
    /><path d="M5 21h14" />
  {:else if kind === 'grinder'}
    <path d="M7 3h10l-2 6H9z" /><rect x="6" y="9" width="12" height="8" rx="2" /><path
      d="M9 17v4h6v-4"
    />
  {:else if kind === 'dripper'}
    <path d="M4 5h16l-6 9h-4z" /><path d="M10 14v2h4v-2M7 20h10" />
  {:else if kind === 'filter'}
    <path d="M5 5h14l-7 14z" /><path d="M8.5 9.5h7" />
  {:else if kind === 'brewer'}
    <path d="M8 3h8M9 3v3l-2 2v11a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V8l-2-2V3" /><path d="M7 12h10" />
  {:else}
    <path d="M3 9h18l-2.5 7a3 3 0 0 1-2.8 2H8.3a3 3 0 0 1-2.8-2z" /><path
      d="M8 12h.01M12 12h.01M16 12h.01M10 15h.01M14 15h.01"
    />
  {/if}
</svg>
