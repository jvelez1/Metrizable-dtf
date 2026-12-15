<script lang="ts">
  export let label: string
  export let unit: string
  export let value: number
  export let min: number
  export let max: number
  export let disabled = false
  export let precision = 0
  export let step = 1
  export let change: (n: number) => void
  function commit(e: Event) {
    const field = e.currentTarget as HTMLInputElement
    const n = Number(field.value.replace(',', '.'))
    if (field.value.trim() && Number.isFinite(n))
      change(+Math.min(max, Math.max(min, n)).toFixed(precision))
    field.value = String(+value.toFixed(precision))
  }
</script>

<label class="field" class:muted={disabled}>
  <span>{label}</span>
  <span class="input">
    <input
      type="text"
      inputmode="decimal"
      {disabled}
      aria-label={label}
      value={+value.toFixed(precision)}
      on:focus={(e) => e.currentTarget.select()}
      on:change={commit}
      on:keydown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = String(value)
          e.currentTarget.blur()
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          change(
            // Width and height keep their own precision. Finer steps need rounding.
            +Math.max(
              min,
              Math.min(max, value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)),
            ).toFixed(Math.max(precision, 3)),
          )
        }
      }}
    /><span>{unit}</span>
  </span>
</label>
