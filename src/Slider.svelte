<script lang="ts">
  export let label: string
  export let value: number
  export let update: (v: number, coalesce: boolean) => void
  export let disabled = false
  export let unit = '%'
  export let min = 0
  export let max = 100
  let dragging = false
</script>

<div class="slide" class:muted={disabled}>
  <div class="row"><span>{label}</span><b>{value}{unit}</b></div>
  <input
    type="range"
    aria-label={label}
    {disabled}
    {min}
    {max}
    step="1"
    {value}
    on:pointerdown={() => (dragging = false)}
    on:pointerup={() => (dragging = false)}
    on:blur={() => (dragging = false)}
    style={'--progress:' + (100 * (value - min)) / (max - min) + '%'}
    on:input={(e) => {
      update(+e.currentTarget.value, dragging)
      dragging = true
    }}
    on:change={() => (dragging = false)}
  />
</div>
