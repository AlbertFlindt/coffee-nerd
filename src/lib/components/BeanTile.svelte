<script lang="ts">
  // BeanTile (design-system/components.md): a bag in a rail, its roast age in a cream block, then
  // its name, roaster and state. A finished bag is greyed out.
  let {
    name,
    roaster,
    days,
    state,
    finished = false
  }: {
    name: string;
    roaster: string | null;
    days: number;
    state: string | null;
    finished?: boolean;
  } = $props();
</script>

<span class="cn-bean-tile__age">
  <span class="cn-bean-tile__days">{days}</span><br /><span class="cn-bean-tile__unit"
    >{days === 1 ? 'day' : 'days'}</span
  ><br /><span class="cn-bean-tile__since">since roast</span>
</span>
<span class="cn-bean-tile__name">{name}</span>
{#if roaster}<span class="cn-bean-tile__meta">{roaster}</span>{/if}
{#if state}<span class="cn-bean-tile__state">{finished ? 'Finished' : state}</span>{/if}
