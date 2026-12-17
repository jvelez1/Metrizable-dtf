<script lang="ts">
  import { onMount } from 'svelte'
  import Worker from './render.worker?worker&inline'
  import { candidate, differences } from './proposal'
  import { checks, messages } from './share'
  import { translate, issue } from './strings'
  import { heightMM, patternOf, type DocumentState, type Outputs } from './model'
  import { objectShapes } from './svgObjects'
  import { inspectSvg } from './files'
  export let doc: DocumentState
  export let proposal: string
  export let lang: string
  export let original: HTMLCanvasElement
  export let working: boolean
  export let apply: (doc: DocumentState, proposal: string) => void
  export let decline: () => void
  const proposed = candidate(doc, proposal)
  const before = doc.snapshots[doc.cursor]
  const after = proposed.snapshots[proposed.cursor]
  const diff = differences(before, after)
  let left: HTMLCanvasElement, right: HTMLCanvasElement
  let result: Outputs | undefined
  let error = ''
  $: tr = (en: string, es: string) => (lang === 'es' ? es : en)
  $: t = (v: string) => translate(lang, v)
  const labels = {
    width: 'Width',
    ppi: 'Resolution',
    lpi: 'Frequency',
    angle: 'Angle',
    reduction: 'Coverage reduction',
    tolerance: 'Tolerance',
    color: 'Color',
    shape: 'Shape',
    black: 'Black',
    white: 'White',
    custom: 'Custom',
    screen: 'Halftone',
    fine: 'Fine detail',
    glow: 'Glow & neon',
    smooth: 'Smooth edges',
    shadows: 'Shadows',
    highlights: 'Highlights',
    detail: 'Protection strength',
    detailWidth: 'Stroke width',
    edge: 'Remove faint pixels',
    clean: 'Clean edge color',
    dot: 'Dot size',
    wear: 'Wear',
    wearSize: 'Patch size',
    seed: 'Variation',
    pattern: 'Pattern image',
  }
  function show(value: string | boolean | number, language: string) {
    if (value === '') return '—'
    if (typeof value === 'boolean') return translate(language, value ? 'On' : 'Off')
    if (typeof value === 'string') return translate(language, value[0].toUpperCase() + value.slice(1))
    return String(value)
  }
  onMount(() => {
    const worker = new Worker()
    function fail() {
      error = 'render'
      worker.terminate()
    }
    worker.onerror = fail
    worker.onmessage = ({ data }: MessageEvent<Outputs>) => {
      worker.terminate()
      if (data.error || !data.rendered) {
        error = data.error ?? 'render'
        return
      }
      right.width = data.w
      right.height = data.h
      right.getContext('2d')!.putImageData(new ImageData(data.rendered, data.w, data.h), 0, 0)
      delete data.rendered
      delete data.before
      result = data
    }
    try {
      const k = Math.min(1, 1024 / Math.max(original.width, original.height))
      left.width = Math.max(1, Math.round(original.width * k))
      left.height = Math.max(1, Math.round(original.height * k))
      left.getContext('2d')!.drawImage(original, 0, 0, left.width, left.height)
      const source = doc.source
      const normalized=source.type==='svg'?inspectSvg(source.bytes).normalized:undefined
      worker.postMessage({
        id: 1,
        source,
        settings: after,
        pattern: patternOf(proposed, after),
        mode: 'draft',
        normalized,
        objects:objectShapes(normalized,after.studio),
      })
    } catch {
      fail()
    }
    return () => worker.terminate()
  })
</script>

<div class="comparison">
  <figure>
    <figcaption>{tr('Current', 'Actual')}</figcaption>
    <canvas bind:this={left} aria-label={tr('Current design', 'Diseño actual')}></canvas>
  </figure>
  <figure>
    <figcaption>{tr('Proposed', 'Propuesta')}</figcaption>
    <canvas bind:this={right} aria-label={tr('Proposed design', 'Diseño propuesto')}></canvas>
  </figure>
</div>
<div class="summary">
  <strong>{after.width} × {heightMM(after, doc.source)} mm · {after.ppi} ppi</strong>
  {#if JSON.stringify(before.studio) !== JSON.stringify(after.studio)}
    <div class="row"><span>{t('Selection mask')} · {t('Effects')}</span><b>{tr('Changed', 'Cambio')}</b></div>
  {/if}
  {#each diff as [field, from, to]}
    <div class="row"><span>{t(labels[field])}</span><b>{show(from, lang)} → {show(to, lang)}</b></div>
  {/each}
  {#if error}<span class="alert red">{issue(lang, error)}</span>
  {:else if result}
    <span>{result.tw} × {result.th} px · {tr('Preview', 'Vista previa')}</span>
    {#each checks(proposed, after, result) as i}<span class="alert">{t(messages[i])}</span>{/each}
  {:else}{t('Rendering…')}{/if}
</div>
<div class="actions">
  <button class="outline" disabled={working} on:click={decline}>
    {tr('Discard proposal', 'Descartar propuesta')}
  </button>
  {#if proposal.split(' ')[2] === 'requested'}
    <button
      class="primary"
      disabled={working || !result || !result.visible || !!error}
      on:click={() => apply(proposed, proposal)}
    >
      {working ? tr('Saving…', 'Guardando…') : tr('Apply and save', 'Aplicar y guardar')}
    </button>
  {:else}
    <span>{tr('Awaiting commands_apply', 'Esperando commands_apply')}</span>
  {/if}
</div>

<style>
  .actions {
    flex-wrap: wrap;
  }
  .comparison {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  figure {
    margin: 0;
  }
  figcaption {
    font-size: 12px;
    color: var(--faint);
    margin: 0 0 6px;
  }
  canvas {
    width: 100%;
    height: clamp(100px, 25vh, 220px);
    object-fit: contain;
    background: repeating-conic-gradient(#282b30 0% 25%, #363a3e 25% 50%) 0/14px 14px;
    border-radius: 8px;
  }
  .row {
    gap: 12px;
    flex-wrap: wrap;
  }
</style>
