<script lang="ts">
  import {
    Pipette,
    Eye,
    EyeOff,
    Trash2,
    ShieldCheck,
    Eraser,
    Sparkles,
    Layers,
    Plus,
    WandSparkles,
    Brush,
    Lasso,
    Shapes,
    Check,
    X,
    ArrowUp,
    ArrowDown,
    ChevronLeft,
    ChevronRight,
  } from '@lucide/svelte'
  import { objectThumbnails } from './svgObjects'
  import Slider from './Slider.svelte'
  import { translate } from './strings'
  import {
    canTint,
    mixable,
    maxMix,
    mixPart,
    finishLabels,
    type MixFinish,
    type MixPart,
    hasFinish,
    hasRelief,
    goldStyles,
    defaultLighting,
    type Lighting,
    finishName,
    isMaterial,
    layersOf,
    stack,
    whole,
    isWhole,
    studioSettings,
    maxLayers,
    maxSamples,
    type Studio,
    type Layer,
    type Step,
    type Finish,
  } from './studio'
  import type { Outputs } from './model'
  export let lang: string
  export let studio: Studio | undefined
  export let result: Outputs | undefined
  export let busy: boolean
  export let disabled: boolean
  export let picking: boolean
  export let mask: boolean
  export let activeLayer: number
  export let tool: string
  export let size: number
  export let objects: string[]
  export let normalized: string | undefined
  export let update: (next: Studio | undefined, show: boolean, replace?: boolean, active?: number) => void
  export let toggleMask: () => void
  let mode = 'New selection'
  let tolerance = 10
  let color = '#000000'
  let index = 0
  let page = 0
  let selection: HTMLElement
  let warning = ''
  const modes = ['New selection', 'Add', 'Subtract']
  let combining = false
  const effects = [...mixable, 'none'] as const
  const hints: Record<Finish, string> = {
    none: 'Pick a finish for the whole artwork or select a part first.',
    protect: 'Keep the original pixels here, even with knockout or halftone.',
    remove: 'Turn the selected area transparent.',
    wear: 'Fade the selected area in irregular patches.',
    gold: 'Gold and Chrome simulate reflections in color. No metallic ink.',
    chrome: 'Gold and Chrome simulate reflections in color. No metallic ink.',
    liquid: 'Reflections bend around the outline. Scale changes the curves.',
    holographic: 'A fixed spectrum of color. Scale changes the width of the bands.',
    glitter: 'Scale changes the flake size. Check the sparkles at full resolution.',
    neon: 'The glow follows the inside edge and keeps the background clear.',
    cracked: 'Cracks open transparent gaps. Scale changes their spacing.',
    puff: 'Light and shadow simulate a raised print. Scale changes the rim width.',
    embroidery: 'Scale changes the stitch size. Inspect the threads at full resolution.',
    vintage: 'A warm, faded palette with fine grain.',
  }
  const swatches = __FINISH_SWATCHES__
  const tintDefault = (id: Finish) => (id === 'neon' ? '#11f0ff' : id === 'glitter' ? '#f5a83b' : '#ed6961')
  function setTint(tint?: string) {
    if (!layer) return
    const { tint: previous, ...rest } = layer
    const next = layers.slice()
    next[activeLayer] = tint ? { ...rest, tint } : rest
    save(next)
  }
  const tools = [
    ['SVG object', Shapes],
    ['Wand', WandSparkles],
    ['Color', Pipette],
    ['Brush', Brush],
    ['Lasso', Lasso],
  ] as const
  $: t = (s: string) => translate(lang, s)
  $: layers = layersOf(studio)
  $: layer = layers[activeLayer]
  $: additions = layer?.mix ?? []
  $: if (!layer?.lighting) combining = false
  $: sharedLight = layer && (hasRelief(layer.finish) || additions.some((p) => hasRelief(p.finish)))
  $: all = !layer || isWhole(layer)
  $: steps = layer?.samples ?? []
  $: active = Math.min(index, steps.length - 1)
  $: current = steps[active]
  $: if (tool === 'SVG object' && !objects.length) tool = 'Wand'
  $: object = current && !Array.isArray(current) && current.tool === 'object' ? current.object : -1
  $: if (object >= 0) page = Math.floor(object / 4)
  $: first = Math.min(page, Math.max(0, Math.ceil(objects.length / 4) - 1)) * 4
  $: thumbnails = tool === 'SVG object' ? objectThumbnails(normalized, first, objects.length - first) : []
  $: scope = all
    ? t('Whole artwork')
    : steps.length === 1 && object >= 0 && !layer?.invert
      ? t('Object') + ' ' + (object + 1)
      : t('Selection')
  $: if (!layer) mode = 'New selection'
  $: full = steps.length >= maxSamples && mode !== 'New selection'
  $: selected = result?.selected ?? 0
  const hex = (rgb: number) => '#' + rgb.toString(16).padStart(6, '0')
  function save(next: Layer[], show = false, replace = false, at = activeLayer) {
    picking = false
    const result = stack(next)
    warning = ''
    try {
      if (result) studioSettings(result)
    } catch {
      warning = 'Selection limit reached. Undo a stroke or simplify the mask.'
      return
    }
    update(result, show, replace, at)
  }
  function edit(changes: Partial<Layer>, show = mask, replace = false) {
    const next = layers.slice()
    next[activeLayer] = { ...(layer ?? whole()), ...changes }
    save(next, show, replace)
  }
  function finish(effect: Finish) {
    const { hidden, ...visible } = layer ?? whole()
    if (effect !== visible.finish) {
      delete visible.tint
      delete visible.scale
      delete visible.lighting
      const keep = visible.mix?.filter((p) => p.finish !== effect)
      if (hasFinish(effect) && keep?.length) visible.mix = keep
      else delete visible.mix
      if (hasFinish(effect)) visible.lighting = defaultLighting(effect)
    }
    const next = layers.slice()
    next[activeLayer] = {
      ...visible,
      finish: effect,
      strength:
        effect === 'wear' && visible.finish !== 'wear'
          ? 45
          : visible.finish === 'wear' && effect !== 'wear'
            ? 100
            : visible.strength || 100,
    }
    save(next)
  }
  function setStudio(enabled: boolean) {
    if (!layer || layer.mix || enabled === !!layer.lighting) return
    const next = layers.slice()
    const copy = { ...layer }
    if (enabled) copy.lighting = defaultLighting(layer.finish)
    else {
      delete copy.lighting
      if (!isMaterial(layer.finish)) delete copy.scale
    }
    next[activeLayer] = copy
    save(next)
  }
  function setMix(parts: MixPart[], replace = false) {
    if (!layer?.lighting || parts.length > maxMix) return
    const next = layers.slice()
    const { mix, ...base } = layer
    next[activeLayer] = parts.length ? { ...base, mix: parts } : base
    save(next, false, replace)
  }
  function togglePart(id: MixFinish) {
    if (id === layer?.finish) return
    const kept = additions.filter((p) => p.finish !== id)
    setMix(kept.length === additions.length ? [...kept, mixPart(id)] : kept)
  }
  function adjustPart(index: number, patch: Partial<MixPart>, replace = false) {
    setMix(
      additions.map((p, i) => (i === index ? { ...p, ...patch } : p)),
      replace,
    )
  }
  function movePart(i: number, by: number) {
    const next = additions.slice()
    next.splice(i + by, 0, ...next.splice(i, 1))
    setMix(next)
  }
  function tune(change: Partial<Lighting>, replace = false) {
    if (layer?.lighting) edit({ lighting: { ...layer.lighting, ...change } }, false, replace)
  }
  function showSelection() {
    const panel = selection.closest('.scroll')
    if (panel) panel.scrollTop = 0
    selection.focus({ preventScroll: true })
  }
  function enter(id: number) {
    combining = false
    showSelection()
    mode = 'New selection'
    index = 0
    warning = ''
    picking = false
    update(studio, false, false, id)
  }
  function toggle(id: number) {
    const next = layers.slice()
    const { hidden, ...rest } = next[id]
    next[id] = hidden ? rest : { ...rest, hidden: true }
    save(next)
  }
  function remove() {
    combining = false
    const next = layers.filter((_, i) => i !== activeLayer)
    mode = 'New selection'
    index = 0
    save(next, false, false, Math.max(0, Math.min(activeLayer, next.length - 1)))
  }
  function add() {
    showSelection()
    mode = 'New selection'
    index = 0
    save([...layers, whole()], false, false, layers.length)
  }
  function selectAll() {
    mode = 'New selection'
    index = 0
    edit({ samples: whole().samples, invert: false }, false)
  }
  function sample(step: Step) {
    if (disabled || busy || full) return
    const replace = mode === 'New selection' || !layer
    const samples: Step[] = replace ? [] : steps.slice()
    const invert = !replace && !!layer?.invert
    const sub = !replace && (mode === 'Subtract') !== invert ? 1 : 0
    if (Array.isArray(step)) step[4] = sub
    else step.subtract = sub
    samples.push(step)
    index = samples.length - 1
    edit({ samples, invert }, true)
  }
  export function pick(rgb: number, x = 0, y = 0) {
    color = hex(rgb)
    sample([
      rgb,
      !all && Array.isArray(current) ? current[1] : tolerance,
      tool === 'Wand' ? x : 0,
      tool === 'Wand' ? y : 0,
      0,
    ])
  }
  export function stroke(points: number[]) {
    if (tool === 'Lasso' && points.length < 6) {
      warning = 'Draw around an area.'
      return
    }
    sample({ tool: tool === 'Brush' ? 'brush' : 'lasso', points, size, subtract: 0 })
  }
  function adjust(value: number, replace: boolean) {
    tolerance = value
    if (all || !Array.isArray(current)) return
    const samples = steps.slice()
    samples[active] = [current[0], value, current[2], current[3], current[4]]
    edit({ samples }, mask, replace)
  }
</script>

<section class="selection" bind:this={selection} tabindex="-1" aria-label={t('Selection')}>
  <h2>
    <WandSparkles />{t('Selection')}<span class="grow"></span>
    <button class="outline add" {disabled} aria-pressed={all} on:click={selectAll}>{t('Select all')}</button>
  </h2>
  <div class="selectionTools" role="group" aria-label={t('Selection tool')}>
    {#each tools as [label, Icon]}
      {#if label !== 'SVG object' || objects.length}
        <button
          {disabled}
          aria-pressed={tool === label}
          title={t(label)}
          aria-label={t(label)}
          on:click={() => {
            picking = false
            tool = label
            warning = ''
          }}
        >
          <svelte:component this={Icon} />{t(label === 'SVG object' ? 'Object' : label)}
        </button>
      {/if}
    {/each}
  </div>
  {#if layer}
    <div class="group" role="group" aria-label={t('Selection mode')}>
      {#each modes as choice}
        <button
          aria-pressed={mode === choice}
          {disabled}
          on:click={() => {
            picking = false
            mode = choice
          }}
        >
          {t(choice)}
        </button>
      {/each}
    </div>
  {/if}
  {#if tool === 'SVG object'}
    {#if thumbnails.length}
      <div class="objects" role="group" aria-label={t('SVG objects')}>
        {#if objects.length > 4}
          <button
            class="arrow"
            aria-label={t('Previous objects')}
            disabled={first === 0}
            on:click={() => page--}
          >
            <ChevronLeft />
          </button>
        {/if}
        <div class="tiles">
          {#each thumbnails as src, i}
            {@const id = first + i}
            <button
              title={objects[id]}
              aria-label={t('Object') + ' ' + (id + 1)}
              aria-pressed={object === id}
              disabled={disabled || busy || full}
              on:click={() => sample({ tool: 'object', object: id, subtract: 0 })}
            >
              <img {src} alt="" /><span>{id + 1}</span>
            </button>
          {/each}
        </div>
        {#if objects.length > 4}
          <button
            class="arrow"
            aria-label={t('Next objects')}
            disabled={first + 4 >= objects.length}
            on:click={() => page++}
          >
            <ChevronRight />
          </button>
        {/if}
      </div>
    {/if}
    {#if !thumbnails.length || objects.length > 4}
      <select
        aria-label={t('Select object')}
        disabled={disabled || busy || full}
        on:change={(event) => {
          const field = event.currentTarget
          if (field.selectedIndex > 0)
            sample({ tool: 'object', object: field.selectedIndex - 1, subtract: 0 })
          field.selectedIndex = 0
        }}
      >
        <option disabled selected>{t('Select object')} · {objects.length}</option>
        {#each objects as label}<option>{label}</option>{/each}
      </select>
    {/if}
  {:else}
    {#if tool === 'Color'}
      <div class="inputColor">
        <input type="color" aria-label={t('Selection color')} bind:value={color} {disabled} /><span>
          {color.toUpperCase()}
        </span>
        <button
          class="outline"
          disabled={busy || disabled || full || !result}
          on:click={() => pick(parseInt(color.slice(1), 16))}
        >
          {t('Use color')}
        </button>
      </div>
    {/if}
    {#if tool === 'Brush'}
      <label class="brush">
        {t('Brush size')} <input type="range" min="1" max="100" step="1" {disabled} bind:value={size} />
        {size / 5}%
      </label>
    {/if}
    <button
      class="sample"
      class:enabled={picking}
      aria-pressed={picking}
      disabled={disabled || (!picking && (full || busy || !result))}
      on:click={() => (picking = !picking)}
    >
      <Pipette />{t(
        picking
          ? 'Cancel picking'
          : tool === 'Brush'
            ? 'Paint on artwork'
            : tool === 'Lasso'
              ? 'Draw on artwork'
              : 'Pick on artwork',
      )}
    </button>
  {/if}
  {#if warning}<p class="empty" role="alert">{t(warning)}</p>
  {:else if full}<p>{t('Eight samples used. Replace or undo a sample.')}</p>
  {:else if tool === 'Wand' || tool === 'Color'}<p>
      {t(
        tool === 'Wand'
          ? 'Pick one continuous area of the same color.'
          : 'Select this color everywhere in the artwork.',
      )}
    </p>{/if}
  {#if layer && !all && !(tool === 'SVG object' && object >= 0 && steps.length === 1 && thumbnails.length)}
    <div class="samples" role="group" aria-label={t('Samples')}>
      {#each steps as step, i}
        {@const label = Array.isArray(step)
          ? hex(step[0])
          : step.tool === 'object'
            ? t('Object') + ' ' + (step.object + 1)
            : t(step.tool === 'brush' ? 'Brush' : 'Lasso')}
        <button
          aria-label={t('Sample') + ' ' + (i + 1) + ' ' + label}
          title={label}
          aria-pressed={i === active}
          on:click={() => {
            index = i
            if (Array.isArray(step)) {
              color = hex(step[0])
              tolerance = step[1]
              tool = step[2] ? 'Wand' : 'Color'
            }
          }}
        >
          {#if Array.isArray(step)}<span style:background={hex(step[0])}></span>{:else}{label}{/if}{(
            Array.isArray(step) ? step[4] : step.subtract
          )
            ? '−'
            : '+'}
        </button>
      {/each}
    </div>
  {/if}
  {#if tool === 'Color' || tool === 'Wand'}
    <Slider
      label={t('Selection tolerance')}
      value={!all && Array.isArray(current) ? current[1] : tolerance}
      {disabled}
      update={adjust}
    />
  {/if}
  {#if layer}
    <div class="group actionsMask">
      <button aria-pressed={layer.invert} {disabled} on:click={() => edit({ invert: !layer.invert }, true)}>
        {t('Invert')}
      </button>
      <button aria-pressed={mask} {disabled} on:click={toggleMask}>
        {t(mask ? 'Hide mask' : 'Show mask')}
      </button>
    </div>
    <p role="status" class:empty={!busy && !selected}>
      {#if busy}{t('Rendering…')}{:else if !selected}{t(
          'Nothing selected. Check the sample or tolerance.',
        )}{:else if result}{((100 * selected) / (result.w * result.h)).toLocaleString(lang, {
          maximumFractionDigits: 2,
        })}% {t('of canvas')} · {t(
          result.w === result.tw && result.h === result.th ? 'Full resolution' : 'Draft',
        )}{/if}
    </p>
  {/if}
</section>

<section>
  <h2>
    <Sparkles />{t('Effects Studio')}<span class="grow"></span><small>
      {scope}
    </small>
  </h2>
  {#if layer?.lighting}
    <div class="group switch" role="group" aria-label={t('Edit finish')}>
      <button {disabled} aria-pressed={!combining} on:click={() => (combining = false)}>
        {t('Base finish')}
      </button>
      <button {disabled} aria-label={t('Combine effects')} aria-pressed={combining} on:click={() => (combining = true)}>
        <Plus />{t('Combine effects')}{#if additions.length}
          ({additions.length}){/if}
      </button>
    </div>
  {/if}
  {#if combining && layer?.lighting}
    <div class="mixHead">
      <b>{t(finishName[layer.finish])}</b>
      <small>{additions.length} / {maxMix} {t('added')}</small>
    </div>
    <p class="mixHelp">
      {t(
        additions.length === maxMix
          ? 'Remove an effect to add another.'
          : 'Choose up to three effects for this selection. They apply in the order shown.',
      )}
    </p>
    <div class="finishes mixer" role="group" aria-label={t('Combine effects')}>
      {#each mixable.filter((f) => f !== layer.finish) as id}
        {@const chosen = additions.some((p) => p.finish === id)}
        <button
          disabled={disabled || (!chosen && additions.length === maxMix)}
          aria-pressed={chosen}
          title={t(hints[id])}
          on:click={() => togglePart(id)}
        >
          {#if chosen}<span class="tick"><Check /></span>{/if}
          <img src={swatches[id]} alt="" />{t(finishName[id])}
        </button>
      {/each}
    </div>
  {:else}
    <div class="finishes" role="group" aria-label={t('Effects Studio')}>
      {#each effects as id}
        <button
          {disabled}
          aria-pressed={(layer?.finish ?? 'none') === id}
          title={t(hints[id])}
          on:click={() => {
            if (layer || id !== 'none') finish(id)
          }}
        >
          <img src={swatches[id]} alt="" />{t(finishName[id])}
        </button>
      {/each}
    </div>
  {/if}
  {#if layer?.mix}
    <div class="mixHead">
      <b>{t('Mix')} · {t(finishName[layer.finish])}</b>
      <button class="outline" {disabled} on:click={() => setMix([])}>{t('Clear mix')}</button>
    </div>
    {#each additions as part, i (part.finish)}
      {@const name = t(finishName[part.finish])}
      <div class="part" role="group" aria-label={name}>
        <div class="partHead">
          <img src={swatches[part.finish]} alt="" />
          <b>{i + 1} · {name}</b>
          {#if additions.length > 1}
            <button
              disabled={disabled || i === 0}
              aria-label={t('Move up') + ' · ' + name}
              on:click={() => movePart(i, -1)}
            >
              <ArrowUp />
            </button>
            <button
              disabled={disabled || i === additions.length - 1}
              aria-label={t('Move down') + ' · ' + name}
              on:click={() => movePart(i, 1)}
            >
              <ArrowDown />
            </button>
          {/if}
          <button
            {disabled}
            aria-label={t('Remove from mix') + ' · ' + name}
            on:click={() => togglePart(part.finish)}
          >
            <X />
          </button>
        </div>
        {#if part.finish === 'gold'}
          <select
            {disabled}
            aria-label={t('Gold finish')}
            value={part.alloy ?? 0}
            on:change={(event) => adjustPart(i, { alloy: Number(event.currentTarget.value) })}
          >
            {#each goldStyles as title, alloy}<option value={alloy}>{t(title)}</option>{/each}
          </select>
        {/if}
        <Slider
          label={name + ' · ' + t('Strength')}
          value={part.strength}
          {disabled}
          update={(strength, r) => adjustPart(i, { strength }, r)}
        />
        <Slider
          label={name + ' · ' + t('Scale')}
          min={25}
          max={200}
          value={part.scale}
          {disabled}
          update={(scale, r) => adjustPart(i, { scale }, r)}
        />
      </div>
    {/each}
    {#if additions.some((p) => p.finish === 'cracked' || p.finish === 'wear')}
      <p class="empty">{t('Cracks and wear open transparent gaps. Check at full resolution.')}</p>
    {/if}
  {/if}
  {#if layer && layer.finish !== 'none'}
    {#if layer.mix}
      <div class="mixHead">
        <b>{t('Base finish')} · {t(finishName[layer.finish])}</b><small>{t('Studio')}</small>
      </div>
    {:else if hasFinish(layer.finish)}
      <div class="group" role="group" aria-label={t('Rendering style')}>
        <button {disabled} aria-pressed={!layer.lighting} on:click={() => setStudio(false)}>
          {t('Classic')}
        </button>
        <button {disabled} aria-pressed={!!layer.lighting} on:click={() => setStudio(true)}>
          {t('Studio')}
        </button>
      </div>
    {/if}
    {#if layer.finish === 'gold' && layer.lighting}
      <div class="goldTitle">{t('Gold finish')}<b>{t(goldStyles[layer.lighting.alloy])}</b></div>
      <div class="gold" role="group" aria-label={t('Gold finish')}>
        {#each goldStyles as title, alloy}
          <button
            {disabled}
            title={t(title)}
            aria-label={t(title)}
            aria-pressed={layer.lighting.alloy === alloy}
            on:click={() => tune({ alloy })}
          >
            <img src={swatches[alloy ? 'gold' + alloy : 'gold']} alt="" />
          </button>
        {/each}
      </div>
    {/if}
    {#if layer.finish !== 'protect'}
      <Slider
        label={t('Effect strength')}
        value={layer.strength}
        {disabled}
        update={(strength, r) => edit({ strength }, false, r)}
      />
    {/if}
    {#if layer.lighting || isMaterial(layer.finish)}
      <Slider
        label={t('Effect scale')}
        min={25}
        max={200}
        value={layer.scale ?? 100}
        {disabled}
        update={(scale, r) => edit({ scale }, false, r)}
      />
    {/if}
    {#if layer.lighting}
      {#if layer.mix}<div class="mixHead"><b>{t('Shared lighting')}</b></div>{/if}
      {#if sharedLight}
        <Slider
          label={t('Light angle')}
          unit="°"
          max={359}
          value={layer.lighting.angle}
          {disabled}
          update={(angle, r) => tune({ angle }, r)}
        />
        <Slider
          label={t('Relief')}
          value={layer.lighting.depth}
          {disabled}
          update={(depth, r) => tune({ depth }, r)}
        />
      {/if}
      <Slider
        label={t('Roughness')}
        value={layer.lighting.roughness}
        {disabled}
        update={(roughness, r) => tune({ roughness }, r)}
      />
    {/if}
    {#if canTint(layer.finish)}
      <div class="inputColor">
        <label class="tint">
          <input
            type="color"
            aria-label={t('Effect color')}
            {disabled}
            value={layer.tint ?? tintDefault(layer.finish)}
            on:change={(event) => setTint(event.currentTarget.value)}
          />
          {layer.tint?.toUpperCase() ??
            (layer.finish === 'puff' || layer.finish === 'embroidery'
              ? t('Original colors')
              : tintDefault(layer.finish).toUpperCase())}
        </label>
        <button class="outline" disabled={disabled || !layer.tint} on:click={() => setTint()}>
          {t('Reset color')}
        </button>
      </div>
    {/if}
  {/if}
  <p>{t(layer?.hidden ? 'Layer hidden. Show it to see changes.' : hints[layer?.finish ?? 'none'])}</p>
  <div class="group actionsMask">
    <button
      disabled={disabled || !layer}
      aria-pressed={layer?.finish === 'remove'}
      on:click={() => finish('remove')}
    >
      <Eraser />{t('Remove')}
    </button>
    <button
      disabled={disabled || !layer}
      aria-pressed={layer?.finish === 'protect'}
      on:click={() => finish('protect')}
    >
      <ShieldCheck />{t('Protect')}
    </button>
  </div>
</section>
<section>
  <h2>
    <Layers />{t('Effect layers')}<span class="grow"></span>
    <button class="outline add" disabled={disabled || layers.length >= maxLayers} on:click={add}>
      <Plus />{t('Add layer')}
    </button>
  </h2>
  {#each layers.map((_, i) => layers.length - 1 - i) as id}
    {@const item = layers[id]}
    <div class="layer" class:current={id === activeLayer}>
      <button
        class="icon"
        {disabled}
        aria-label={t(item.hidden ? 'Show layer' : 'Hide layer') + ' ' + (id + 1)}
        on:click={() => toggle(id)}
      >
        {#if item.hidden}<EyeOff />{:else}<Eye />{/if}
      </button>
      <button
        class="name"
        aria-pressed={id === activeLayer}
        {disabled}
        aria-label={t('Layer') + ' ' + (id + 1)}
        on:click={() => enter(id)}
      >
        {id + 1} · {finishLabels(item).map(t).join(' + ')}<small>
          {t(isWhole(item) ? 'Whole artwork' : 'Selection')}
        </small>
      </button>
      {#if id === activeLayer}<button
          class="icon"
          {disabled}
          aria-label={t('Delete layer')}
          title={t('Delete layer')}
          on:click={remove}
        >
          <Trash2 />
        </button>{/if}
    </div>
  {/each}
  {#if !layers.length}<p>{t('The first effect creates a layer automatically.')}</p>{/if}
</section>

<style>
  small {
    color: var(--faint);
    font-size: 11px;
    font-weight: 500;
  }
  .layer,
  .selectionTools,
  .brush {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 8px;
    font-size: 12px;
  }
  .layer {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 2px;
  }
  .layer.current {
    border-color: var(--accent);
    background: #203c37;
  }
  .name {
    white-space: normal;
    text-align: left;
    flex: 1;
    flex-wrap: wrap;
    min-width: 0;
    padding: 0 2px;
    justify-content: space-between;
    font-size: 12px;
  }
  .selectionTools button {
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 6px;
    min-height: 54px;
    padding: 3px;
    font-size: 11px;
  }
  .selectionTools button[aria-pressed='true'],
  .add[aria-pressed='true'] {
    color: var(--accent);
    background: #203c37;
    border-color: #326258;
  }
  .add {
    font-size: 12px;
    min-height: 28px;
    padding: 0 7px;
    gap: 4px;
  }
  .selection {
    padding-block: 14px;
  }
  .selection h2 {
    margin-bottom: 8px;
  }
  .objects {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 10px;
  }
  .tiles {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 5px;
  }
  .tiles button {
    min-width: 0;
    padding: 3px;
    gap: 2px;
    flex-direction: column;
    font-size: 11px;
    border-color: #404750;
  }
  .tiles img {
    width: 100%;
    height: 40px;
    object-fit: contain;
    background: repeating-conic-gradient(#414750 0 25%, #343942 0 50%) 0 / 12px 12px;
    border-radius: 4px;
  }
  .tiles button[aria-pressed='true'] {
    background: #203c37;
    color: var(--accent);
    border-color: var(--accent);
  }
  .arrow {
    min-width: 24px;
    padding: 0;
    height: 48px;
  }
  select {
    margin-top: 8px;
    width: 100%;
    min-width: 0;
    flex: 1;
    padding: 7px;
    background: #121519;
    color: var(--light);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .brush input {
    min-width: 0;
    flex: 1;
  }

  .group,
  .sample,
  .inputColor,
  .samples {
    display: flex;
    gap: 5px;
    margin-top: 10px;
    width: 100%;
  }
  .group {
    background: #121519;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 3px;
    gap: 2px;
  }
  .group button:first-child {
    flex-grow: 1.28;
  }
  .group button,
  .finishes button {
    flex: 1;
    padding: 0 3px;
    gap: 5px;
    font-size: 12px;
    min-width: 0;
  }
  .group button[aria-pressed='true'] {
    color: var(--light);
    background: #333a42;
  }
  .actionsMask {
    margin-top: 16px;
    background: none;
    border: 0;
    padding: 0;
    gap: 6px;
  }
  .actionsMask button,
  .sample,
  .finishes button,
  .samples button {
    border-color: #404750;
  }
  .actionsMask button[aria-pressed='true'],
  .sample.enabled,
  .finishes button[aria-pressed='true'],
  .samples button[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent);
    background: #203c37;
  }
  .sample {
    min-height: 38px;
    color: var(--accent);
    background: #1b302d;
    border-color: #326258;
  }
  p {
    font-size: 12px;
    color: #b5bec8;
    line-height: 1.55;
    margin: 11px 0 0;
  }
  p.empty {
    color: #ffd894;
  }
  .group.switch {
    margin: 0 0 10px;
  }
  .group.switch button {
    flex: 1 1 auto;
    white-space: normal;
    line-height: 1.2;
    min-height: 36px;
  }
  .group.switch button[aria-pressed='true'] {
    color: var(--accent);
    background: #203c37;
  }
  .mixHead,
  .partHead {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
  }
  .mixHead {
    margin: 14px 0 6px;
    justify-content: space-between;
  }
  .mixHead b,
  .partHead b {
    font-weight: 550;
    color: var(--light);
  }
  .mixHead button {
    font-size: 11px;
    min-height: 28px;
    padding: 0 7px;
  }
  .mixHelp {
    margin: 4px 0 10px;
  }
  .part {
    margin: 8px 0;
    padding: 8px 10px 12px;
    background: #14171b;
    border: 1px solid var(--line);
    border-radius: 9px;
  }
  .partHead b {
    flex: 1;
  }
  .partHead button {
    padding: 0;
    width: 28px;
    min-height: 30px;
  }
  .partHead img {
    width: 36px;
  }
  .mixer button {
    position: relative;
  }
  .tick {
    position: absolute;
    top: 3px;
    right: 3px;
    background: var(--accent);
    color: #10241f;
    border-radius: 50%;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
  }
  .tick :global(svg) {
    width: 12px;
    height: 12px;
    stroke-width: 3;
  }
  .finishes {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 5px;
  }
  .finishes button {
    flex-direction: column;
    padding: 3px 1px 6px;
    background: #14171b;
    gap: 3px;
    font-size: 11px;
    line-height: 1.15;
    white-space: normal;
    text-align: center;
  }
  .finishes button:hover:enabled {
    border-color: var(--accent);
  }
  .finishes img {
    width: 100%;
    height: 40px;
    object-fit: contain;
  }
  .goldTitle {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    margin: 14px 0 7px;
  }
  .goldTitle b {
    color: var(--light);
    font-weight: 500;
  }
  .gold {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
  }
  .gold button {
    background: #14171b;
    min-width: 0;
    padding: 0;
    min-height: 36px;
    border-color: #404750;
  }
  .gold img {
    width: 100%;
  }
  .gold button:hover:enabled,
  .gold button[aria-pressed='true'] {
    background: #203c37;
    border-color: var(--accent);
  }
  .tint {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }
  .tint input {
    width: 32px;
    height: 30px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .inputColor {
    align-items: center;
    font-size: 12px;
    gap: 10px;
  }
  .inputColor button {
    margin-left: auto;
  }
  .samples {
    flex-wrap: wrap;
  }
  .samples button {
    min-width: 28px;
    position: relative;
    padding: 3px;
  }
  .samples span {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    box-shadow: 0 0 0 1px #ffffff42;
  }
</style>
