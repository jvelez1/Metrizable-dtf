<script lang="ts">
  export let label: string
  export let value: number
  export let update: (v: number, coalesce: boolean) => void
  export let disabled = false
  let dragging = false
</script>

<div class="slide" class:muted={disabled}>
  <div class="row"><span>{label}</span><b>{value}%</b></div>
  <input
    type="range"
    aria-label={label}
    {disabled}
    min="0"
    max="100"
    step="1"
    {value}
    on:pointerdown={() => (dragging = false)}
    on:pointerup={() => (dragging = false)}
    on:blur={() => (dragging = false)}
    style={'--progress:' + value + '%'}
    on:input={(e) => {
      update(+e.currentTarget.value, dragging)
      dragging = true
    }}
    on:change={() => (dragging = false)}
  />
</div>
