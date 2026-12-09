<script lang="ts">
  // Metric (design-system/components.md): a value to read, label above, unit muted beside it.
  let {
    label,
    value,
    unit = null,
    small = false,
    changed = false
  }: {
    label: string;
    value: string;
    unit?: string | null;
    small?: boolean;
    changed?: boolean;
  } = $props();
</script>

<span class="cn-metric" class:cn-metric--s={small} class:cn-metric--changed={changed}>
  {#if !small}<span class="cn-metric__label">{label}</span>{/if}
  <span class="cn-metric__value"
    >{value}{#if unit}<span class="cn-metric__unit">{unit}</span>{/if}</span
  >
  {#if small}<span class="cn-metric__label">{label}</span>{/if}
</span>
