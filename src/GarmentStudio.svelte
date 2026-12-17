<script lang="ts">
  import { onMount } from 'svelte'
  import {
    Shirt,
    Plus,
    Upload,
    MinusCircle,
    Download,
    X,
    ScanLine,
    ZoomIn,
    Maximize,
    Check,
    Move,
    CircleAlert,
    LoaderCircle,
    AlignCenterHorizontal,
    RotateCcw,
  } from '@lucide/svelte'
  import Worker from './render.worker?worker&inline'
  import front from './crew-front.webp?url&inline'
  import back from './crew-back.webp?url&inline'
  import sweat from './sweat-front.webp?url&inline'
  import sweatBack from './sweat-back.webp?url&inline'
  import hood from './hood-front.webp?url&inline'
  import hoodBack from './hood-back.webp?url&inline'
  import {
    areas,
    assignArt,
    crew,
    defaults,
    isBack,
    isHem,
    isSleeve,
    local,
    measures,
    models,
    side,
    sizes,
    switchZone,
    zones,
    type Frame,
    type Garment,
    type Mockup,
    type Model,
    type Size,
    type Zone,
  } from './garment'
  import { advance, heightMM, patternOf, stem, type DocumentState, type Outputs } from './model'
  import { copyPrint, download, inspectSvg, load, pack } from './files'
  import { titleOf, type Design } from './workspace'
  import { checks, messages } from './checks'
  import { objectShapes } from './svgObjects'
  import { translate } from './strings'
  import Field from './Field.svelte'

  export let lang: string
  export let locked=false
  export let editing=false
  export let live=false
  export let shareImage=false
  export let liveCanvas:HTMLCanvasElement|undefined=undefined
  export let doc: DocumentState
  export let normalized: string | undefined
  export let title: string
  export let close: () => void
  type Prints = NonNullable<DocumentState['prints']>
  export let choices: () => Promise<Design[]>
  export let read: (id: number) => Promise<DocumentState>
  export let apply: (garment: Garment, width: number, prints: Prints) => void

  const t = (s: string) => translate(lang, s)
  const settings = doc.snapshots[doc.cursor]
  const colors = [
    ['Black', '#17191e'],
    ['White', '#f7f5ec'],
    ['Sand', '#c9b999'],
    ['Sage', '#75816d'],
    ['Navy', '#20304c'],
    ['Burgundy', '#732338'],
    ['Clay', '#b45438'],
  ]
  const names: Record<Model, string> = {
    'crew-front-1': 'Crew neck tee',
    'sweat-1': 'Sweatshirt',
    'hood-1': 'Hoodie',
  }
  const labels: Record<Zone, string> = {
    front: 'Front',
    back: 'Back',
    left: 'Left sleeve',
    right: 'Right sleeve',
    'front-hem': 'Front hem',
    'back-hem': 'Back hem',
  }
  const plates: Record<Model, string[]> = {
    'crew-front-1': [front, back],
    'sweat-1': [sweat, sweatBack],
    'hood-1': [hood, hoodBack],
  }
  let g = { ...(settings.garment ?? crew) }
  let width = g.externalWidth ?? settings.width
  const baseline=JSON.stringify([g,width])
  $: editing=!!drag || pending || downloading || JSON.stringify([g,width])!==baseline
  $: liveCanvas=ready && live && !editing && settings.garment && shareImage ? mockupCanvas(aspect) : undefined
  let prints: Prints = { ...doc.prints }
  let options: Design[] = []
  let picker: HTMLInputElement
  let error = ''
  let pending = false
  let output: Worker | undefined
  let libraryFailed = false
  $: ref = g.artwork?.[g.zone]
  $: active = ref ? prints[ref] : doc
  $: selected = { ...active.snapshots[active.cursor], width }
  $: warnings = checks(
    {
      ...active,
      snapshots: [selected],
      cursor: 0,
      confirmed: active.confirmed !== undefined && active.confirmed <= active.cursor ? 0 : undefined,
    },
    selected,
  )
  $: available = [...new Set(Object.values(g.artwork ?? {}))]
  const chart = new Map<string, ReturnType<typeof measures>>()
  const drafts = new Map<Model, { garment: Garment; width: number }>()
  let dialog: HTMLDialogElement
  let canvas: HTMLCanvasElement
  let surface: HTMLDivElement
  let worker: Worker | undefined
  let frame: Mockup | undefined
  let sent = 0,
    latest = 0,
    generation = 0
  let rendering = false,
    disposed = false,
    failed = false
  let issue = ''
  let guides = false,
    zoom = false,
    downloading = false
  let drag:
    | {
        frame: Frame
        id: number
        x: number
        y: number
        offset: number
        below: number
        scale: number
        scaleY: number
      }
    | undefined
  $: placed = areas(g)
  $: arm = isSleeve(g.zone)
  $: hem = isHem(g.zone)
  $: reverse = isBack(g.zone)
  $: hoodie = g.model === 'hood-1'
  $: aspect = frame?.aspect ?? 1
  $: height = heightMM(selected, active.source)
  $: flags = frame?.flags ?? 0
  $: conflict =
    flags & 64
      ? 'The hood covers this area.'
      : flags & 1
        ? 'Outside print area'
        : flags & 32
          ? 'Check the kangaroo pocket.'
          : flags & 2
            ? 'Check seam clearance'
            : flags & 16
              ? 'Exceeds press size'
              : flags & 8
                ? 'Rotate transfer for press'
                : flags & 4
                  ? 'At press edge'
                  : ''
  $: ready = !pending && !!frame && !issue && !failed && sent === latest && !rendering
  $: zoomOrigin = arm ? (g.zone === 'left' ? '85% 40%' : '15% 40%') : hem ? '50% 88%' : '50% 45%'
  $: queue(g, width)
  let currentPlate = ''
  function queue(item: Garment, _width: number) {
    error = ''
    latest++
    issue = ''
    const plate = plates[item.model][Number(isBack(item.zone))]
    if (canvas && plate !== currentPlate) loadPlate(plate)
    else if (worker && !rendering) send()
  }
  function loadPlate(plate: string) {
    currentPlate = plate
    worker?.terminate()
    worker = undefined
    rendering = false
    failed = false
    frame = undefined
    drag = undefined
    canvas.getContext('2d', { willReadFrequently: true })?.clearRect(0, 0, side, side)
    const token = ++generation
    void start(plate, token).catch(() => {
      if (!disposed && token === generation) failed = true
    })
  }
  function printInput(d: DocumentState) {
    const source = d.source
    const svg =
      d === doc ? normalized : source.type === 'svg' ? inspectSvg(source.bytes).normalized : undefined
    const { garment, ...current } = d.snapshots[d.cursor]
    return {
      source,
      settings: current,
      normalized: svg,
      pattern: patternOf(d, current),
      objects: objectShapes(svg, current.studio),
    }
  }
  function send(cloth?: Uint8ClampedArray<ArrayBuffer>) {
    if (!worker || disposed) return
    rendering = true
    sent = latest
    const placement = { id: sent, width, garment: g }
    if (cloth) {
      worker.postMessage(
        {
          ...placement,
          cloth,
          design: printInput(doc),
          copies: Object.fromEntries(
            [...new Set(Object.values(g.artwork ?? {}))].map((k) => [k, printInput(prints[k])]),
          ),
        },
        [cloth.buffer],
      )
    } else worker.postMessage(placement)
  }
  async function start(plate: string, token: number) {
    const image = new Image()
    image.src = plate
    await image.decode()
    if (disposed || generation !== token) return
    if (image.naturalWidth !== side || image.naturalHeight !== side) throw Error('template')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw Error('canvas')
    ctx.drawImage(image, 0, 0)
    const cloth = ctx.getImageData(0, 0, side, side).data
    ctx.clearRect(0, 0, side, side)
    worker = new Worker()
    worker.onerror = () => {
      if (generation === token) failed = true
    }
    worker.onmessage = ({ data }: MessageEvent<Mockup & { error?: string }>) => {
      if (disposed || generation !== token) return
      if (data.id !== latest) {
        send()
        return
      }
      rendering = false
      if (data.error) {
        issue = data.error
        return
      }
      ctx.putImageData(new ImageData(data.pixels, side, side), 0, 0)
      frame = data
    }
    send(cloth)
  }
  onMount(() => {
    dialog.showModal()
    void choices()
      .then((list) => {
        if (!disposed) options = list
      })
      .catch(() => {
        libraryFailed = true
      })
    if (!currentPlate) loadPlate(plates[g.model][Number(isBack(g.zone))])
    return () => {
      disposed = true
      output?.terminate()
      worker?.terminate()
      dialog.close()
    }
  })
  function setPrint(key?: string) {
    g = assignArt(g, width, key)
    error = ''
    // Rebuild the worker's immutable source table even when the plate is unchanged.
    loadPlate(plates[g.model][Number(isBack(g.zone))])
  }
  async function choosePrint(value: string, file?: File) {
    if (pending) return
    if (value === 'main') return setPrint()
    if (available.includes(value)) return setPrint(value)
    pending = true
    error = ''
    try {
      const item = options.find((d) => 'design-' + d.id === value)
      if (file && file.size > 36 * 1024 * 1024) throw Error('size')
      const d = file
        ? await load(file.name, new Uint8Array(await file.arrayBuffer()))
        : (item?.doc ?? (item ? await read(item.id) : undefined))
      if (!d) throw Error('project')
      const { key, print } = await copyPrint(d, item?.label)
      if (disposed) return
      const next = { ...prints, [key]: print }
      const candidate = assignArt(g, width, key)
      await pack(advance({ ...doc, prints: next }, { ...settings, garment: candidate }))
      if (disposed) return
      // Keep the original history plus only the live drafts in this dialog.
      const retained = new Set([
        key,
        ...Object.keys(doc.prints ?? {}),
        ...Object.values(g.artwork ?? {}),
        ...[...drafts.values()].flatMap((d) => Object.values(d.garment.artwork ?? {})),
      ])
      prints = Object.fromEntries(Object.entries(next).filter(([id]) => retained.has(id)))
      setPrint(key)
    } catch (e) {
      error =
        (e as Error).message === 'size'
          ? 'Combined project exceeds the size or artwork limit.'
          : 'Could not load this design. Check the original file.'
    } finally {
      pending = false
    }
  }
  async function savePlacement() {
    if (!ready) return
    pending = true
    error = ''
    try {
      const garment = assignArt(g, width, ref)
      const primary = ref ? settings.width : width
      const candidate = advance({ ...doc, prints }, { ...settings, garment, width: primary })
      await pack(candidate)
      if (!disposed) apply(garment, primary, candidate.prints ?? {})
    } catch {
      error = 'Combined project exceeds the size or artwork limit.'
    } finally {
      pending = false
    }
  }
  function downloadPrint() {
    if (!ready) return
    error = ''
    const task = printInput(active)
    const name = stem(active.source.name) + '_' + g.zone + '_' + width + 'mm_' + selected.ppi + 'ppi.png'
    pending = true
    const job = (output = new Worker())
    function done() {
      job.terminate()
      output = undefined
      pending = false
    }
    job.onerror = () => {
      done()
      error = 'Print export failed. Check this design in the editor.'
    }
    job.onmessage = ({ data }: MessageEvent<Outputs>) => {
      done()
      if (disposed) return
      if (data.png) download(new Blob([data.png], { type: 'image/png' }), name)
      else
        error =
          data.error === 'empty' ? 'No ink left' : 'Print export failed. Check this design in the editor.'
    }
    job.postMessage({ ...task, settings: { ...task.settings, width }, id: 1, mode: 'export' })
  }
  function update(patch: Partial<Garment>) {
    g = { ...g, ...patch }
  }
  function resize(size: Size) {
    chart.set(g.model + g.size, { chest: g.chest, drop: g.drop, backDrop: g.backDrop })
    update({ size, ...(chart.get(g.model + size) ?? measures(g.model, size)) })
  }
  function switchModel(model: Model) {
    if (model === g.model) return
    drafts.set(g.model, { garment: g, width })
    const prior = drafts.get(model)
    if (prior) {
      const size = g.size,
        color = g.color
      g = { ...prior.garment, color }
      width = prior.width
      resize(size)
    } else {
      const preset = defaults(g.zone, model, width)
      g = {
        model,
        size: g.size,
        color: g.color,
        zone: g.zone,
        ...measures(model, g.size),
        offset: preset.offset,
        below: preset.below,
      }
      width = preset.width
    }
  }
  function selectZone(zone: Zone, removeCurrent = false) {
    error = ''
    if (g.zone === zone) return
    const next = switchZone(
      g,
      width,
      zone,
      g.saved?.front?.width ?? (g.zone === 'front' ? width : settings.width),
      removeCurrent,
    )
    width = next.width
    g = next.garment
    drag = undefined
  }
  function removeZone() {
    const next = placed.find((z) => z !== g.zone && isBack(z) === reverse) ?? placed.find((z) => z !== g.zone)
    if (next) selectZone(next, true)
  }
  function resetZone() {
    const next = defaults(g.zone, g.model, settings.width)
    width = next.width
    update({ offset: next.offset, below: next.below })
  }
  function mockupCanvas(aspect: number) {
    const output = document.createElement('canvas')
    output.width = Math.round(side * Math.min(aspect, 1))
    output.height = Math.round(side / Math.max(aspect, 1))
    const ctx = output.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, output.width, output.height)
    return output
  }

  function saveMockup() {
    if (!ready || downloading) return
    downloading = true
    const name =
      stem(title + '.png') +
      '_' +
      g.model.split('-')[0] +
      '_' +
      (frame && frame.frames.length > 1 ? frame.frames.map((f) => f.zone).join('-') : g.zone) +
      '_mockup_' +
      g.size +
      '_' +
      g.color.slice(1) +
      '.png'
    const output = mockupCanvas(aspect)
    if (!output) {
      failed = true
      downloading = false
      return
    }
    output.toBlob((blob) => {
      downloading = false
      if (blob) download(blob, name)
      else failed = true
    }, 'image/png')
  }
  function startMove(e: PointerEvent) {
    if (locked || !ready || !frame || e.button !== 0 || !e.isPrimary || issue) return
    const box = surface.getBoundingClientRect()
    const scale = side / box.width
    const scaleY = side / box.height
    const hit = [...frame.frames].reverse().find((item) => {
      const [x, y, w, h] = item.rect
      const [px, py] = local(item, (e.clientX - box.left) * scale, (e.clientY - box.top) * scaleY)
      return px >= x && px <= x + w && py >= y && py <= y + h
    })
    if (!hit) return
    if (hit.zone !== g.zone) selectZone(hit.zone)
    surface.setPointerCapture(e.pointerId)
    drag = {
      frame: hit,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      offset: g.offset,
      below: g.below,
      scale,
      scaleY,
    }
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    const frame = drag.frame
    const [a, b] = local(frame, 0, 0)
    const [x, y] = local(frame, (e.clientX - drag.x) * drag.scale, (e.clientY - drag.y) * drag.scaleY)
    const offset = Math.round(drag.offset + (x - a) / frame.scale[0])
    const below = Math.round(drag.below + ((hem ? -1 : 1) * (y - b)) / frame.scale[1])
    update({ offset: Math.max(-850, Math.min(850, offset)), below: Math.max(-950, Math.min(950, below)) })
  }
</script>

<dialog data-garment bind:this={dialog} aria-label={t('Garment Studio')} on:cancel|preventDefault={close}>
  <div class="topbar">
    <Shirt />
    <h3>{t('Garment Studio')}</h3>
    <span class="filenameLabel">{title}</span>
    {#if live}
      <label class="live" title={t('Only the saved side is shared. Your AI provider may receive the image.')}>
        <input type="checkbox" disabled={editing || !settings.garment || locked} bind:checked={shareImage} />
        {t('Share mockup with AI')}
      </label>
    {/if}
    <button
      class="outline"
      aria-label={t('Download mockup')}
      disabled={!ready || downloading}
      on:click={saveMockup}
    >
      <Download /><span>{t('Download mockup')}</span>
    </button>
    <button class="icon" aria-label={t('Close')} on:click={close}><X /></button>
  </div>
  <div class="body" inert={locked}>
    <div class="photo">
      <div class="toolbar">
        <span>{t(labels[g.zone])} · {placed.length} {t(placed.length === 1 ? 'print' : 'prints')}</span>
        <div>
          <button aria-pressed={guides} on:click={() => (guides = !guides)}><ScanLine />{t('Guides')}</button>
          <button aria-label={t('Detail view')} aria-pressed={zoom} on:click={() => (zoom = !zoom)}>
            {#if zoom}<Maximize />{t('Fit')}{:else}<ZoomIn />2×{/if}
          </button>
        </div>
      </div>
      <div class="viewport">
        <!-- Pointer movement has equivalent numeric controls with arrow-key support. -->
        <div
          class="surface"
          style:--aspect={aspect}
          style:--origin={zoomOrigin}
          class:magnified={zoom}
          bind:this={surface}
          role="group"
          aria-label={t('Print placement')}
          on:pointerdown={startMove}
          on:pointermove={move}
          on:lostpointercapture={() => (drag = undefined)}
          on:pointerup={() => (drag = undefined)}
          on:pointercancel={() => (drag = undefined)}
        >
          <canvas width={side} height={side} bind:this={canvas} aria-label={t('Garment mockup')}></canvas>
          {#if frame && (guides || drag) && !issue}
            {@const [x, y, w, h] = frame.rect}
            {@const [bx, by, bw, bh] = frame.bounds}
            {@const middle = bx + bw / 2}
            {@const inset = frame.inset}
            <svg class="marks" preserveAspectRatio="none" viewBox="0 0 1254 1254" aria-hidden="true">
              <g transform={'matrix(' + frame.matrix.join(' ') + ')'}>
                {#if arm}
                  <path d="M{bx} 0H{bx + bw}L{bx + bw - inset} {bh}H{bx + inset}Z" stroke-dasharray="10 9" />
                {:else}
                  <path
                    d="M{bx + inset} {by}L{bx} {by + inset * 5}V{by + bh}H{bx + bw}V{by + inset * 5}L{bx +
                      bw -
                      inset} {by}"
                    stroke-dasharray="10 9"
                  />
                  {#if hoodie && !reverse}
                    <path class="restricted" d="M355 850H875V1145H355Z" />
                  {:else if hoodie}
                    <path class="restricted" d="M355 140Q615 610 890 140L800 50H450Z" />
                  {/if}
                {/if}
                <path d="M{middle} {by}V{by + bh} M{bx} {frame.seam}H{bx + bw}" stroke-dasharray="10 9" />
                <path d="M{middle} {hem ? by + bh : by}V{hem ? y + h : y}" />
                <rect {x} {y} width={w} height={h} class:problem={flags & 99} />
                <circle cx={middle} cy={hem ? by + bh : by} r="6" />
              </g>
            </svg>
          {/if}
        </div>
        {#if ready && conflict}
          <div class="flag"><CircleAlert />{t(conflict)}</div>
        {/if}
        {#if !frame && !failed && !issue}<LoaderCircle class="spin" />{/if}
        {#if failed || issue}
          <div class="failure" role="alert">
            {t(
              failed
                ? 'The garment preview could not load.'
                : 'Cannot render at this size. Reduce the width or check resolution.',
            )}
          </div>
        {/if}
      </div>
      <div class="caption">
        <Move />{t('Drag artwork to position')}<span>{+width.toFixed(2)} × {+height.toFixed(2)} mm</span>
      </div>
    </div>
    <div class="inspector" inert={pending}>
      <div class="panel">
        <div class="garment-row">
          <strong>{t('Garment')}</strong>
          <select
            aria-label={t('Garment type')}
            value={g.model}
            on:change={(e) => {
              const model = models.find((key) => key === e.currentTarget.value)
              if (model) switchModel(model)
            }}
          >
            {#each models as key}<option value={key}>{t(names[key])}</option>{/each}
          </select>
        </div>
        <div class="sizes" role="group" aria-label={t('Garment size')}>
          {#each sizes as size}<button aria-pressed={g.size === size} on:click={() => resize(size)}>
              {size}
            </button>{/each}
        </div>
        <div class="garment-row">
          <span>{t('Fabric color')}</span><label class="picker">
            {g.color.toUpperCase()}<input type="color" aria-label={t('Fabric color')} bind:value={g.color} />
          </label>
        </div>
        <div class="palette">
          {#each colors as [name, color]}
            <button
              aria-label={t(name)}
              title={t(name)}
              aria-pressed={g.color === color}
              style:background={color}
              on:click={() => update({ color })}
            ></button>
          {/each}
        </div>
        <details>
          <summary>{t('Flat measurements')} · {g.chest} × {reverse ? g.backDrop : g.drop} mm</summary>
          <div class="pair">
            <Field
              label={t('Chest width')}
              unit="mm"
              min={300}
              max={850}
              value={g.chest}
              change={(chest) => update({ chest })}
            />
            <Field
              label={t(reverse ? (hoodie ? 'Hood to hem' : 'Back neck to hem') : 'Collar to hem')}
              unit="mm"
              min={300}
              max={950}
              value={reverse ? g.backDrop : g.drop}
              change={(drop) => update(reverse ? { backDrop: drop } : { drop })}
            />
          </div>
          <p>
            {t(
              reverse && hoodie
                ? 'Measure from the bottom of the folded hood to the hem.'
                : 'Measure across the flat chest and from the lower collar seam to the hem.',
            )}
          </p>
        </details>
        <p>{t('Illustrative template. Check measurements on your garment.')}</p>
      </div>
      <div class="panel">
        <div class="garment-row">
          <strong>{t('Print placement')}</strong>
          <button
            class="icon"
            title={t('Reset placement')}
            aria-label={t('Reset placement')}
            on:click={resetZone}
          >
            <RotateCcw />
          </button>
        </div>
        <div class="zones" role="group" aria-label={t('Print area')}>
          {#each zones as z}
            {@const added = placed.includes(z)}
            <button
              aria-pressed={g.zone === z}
              class:placed={added}
              on:click={() => selectZone(z)}
              title={t(added ? 'Edit print' : 'Add print')}
            >
              {#if added}<Check aria-hidden="true" size={14} />{:else}<Plus
                  aria-hidden="true"
                  size={14}
                />{/if}
              {t(labels[z])}
            </button>
          {/each}
        </div>
        <p>{t('Add areas with +. Select a checkmark to edit an existing print.')}</p>
        {#if placed.length > 1}
          <div class="remove-row">
            <strong>{t(labels[g.zone])}</strong>
            <button on:click={removeZone}><MinusCircle size={14} />{t('Remove print')}</button>
          </div>
        {/if}
        <div class="source-row">
          <label for="zone-design">{t('Design for')} · {t(labels[g.zone])}</label>
          <div>
            <select
              id="zone-design"
              aria-label={t('Design for area')}
              value={ref ?? 'main'}
              on:change={(e) => {
                const value = e.currentTarget.value
                e.currentTarget.value = ref ?? 'main'
                void choosePrint(value)
              }}
            >
              <option value="main">{title} · {t('Editor')}</option>
              {#each available as key}
                <option value={key}>{stem(prints[key].source.name)} · {t('Copy')}</option>
              {/each}
              {#if options.length}
                <optgroup label={t('Workspace')}>
                  {#each options as item}
                    <option value={'design-' + item.id}>
                      {titleOf(item)}{item.project ? ' · ' + item.project : ''}
                    </option>
                  {/each}
                </optgroup>
              {/if}
            </select>
            <button
              class="outline"
              aria-label={t('Import design for area')}
              title={t('Import design for area')}
              on:click={() => picker.click()}
            >
              <Upload size={15} />
            </button>
            <input
              hidden
              type="file"
              accept=".svg,.png,.mdtf"
              bind:this={picker}
              on:change={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void choosePrint('', file)
              }}
            />
          </div>
          {#if libraryFailed}<p class="notice">
              {t('Workspace unavailable. Import a local file instead.')}
            </p>{/if}
          {#if ref}<p>{t('Saved as an independent copy in this garment.')}</p>{/if}
        </div>
        {#if arm}<p>{t("Sleeves are named from the wearer's perspective.")}</p>{/if}
        {#key g.model + g.zone}
          <div class="pair">
            <Field
              label={t('Print width')}
              unit="mm"
              min={1}
              max={2000}
              precision={3}
              value={width}
              change={(n) => (width = n)}
            />
            <Field
              label={t(
                hem ? 'Above hem' : arm ? 'From shoulder' : reverse && hoodie ? 'Below hood' : 'Below collar',
              )}
              unit="mm"
              min={-950}
              max={950}
              value={g.below}
              change={(below) => update({ below })}
            />
          </div>
          <div class="pair">
            <Field
              label={t('Horizontal offset')}
              unit="mm"
              min={-850}
              max={850}
              value={g.offset}
              change={(offset) => update({ offset })}
            />
            <button
              class="outline center"
              aria-label={t('Center artwork')}
              on:click={() => update({ offset: 0 })}
            >
              <AlignCenterHorizontal />{t('Center')}
            </button>
          </div>
        {/key}
        {#if !ref && width !== settings.width}<p class="notice">
            {t('Applying changes the print width in the editor.')}
          </p>{/if}
      </div>
      <div class="panel checks" aria-live="polite">
        <strong>{t('Placement checks')}</strong>
        {#if ready}
          {#each [[1, arm ? 'Inside sleeve' : reverse ? 'Inside back panel' : 'Inside front panel', arm ? 'Outside sleeve' : reverse ? 'Outside back panel' : 'Outside front panel'], [2, 'Clear of seams', 'Check seam clearance'], [28, 'Fits 450 × 500 mm', flags & 4 ? 'At press edge' : flags & 8 ? 'Rotate transfer for press' : 'Exceeds press size']] as check}
            {@const warning = flags & Number(check[0])}
            <div class:notice={warning}>
              {#if warning}<CircleAlert />{:else}<Check />{/if}{t(String(check[warning ? 2 : 1]))}
            </div>
          {/each}
          {#if flags & 32}<div class="notice"><CircleAlert />{t('Check the kangaroo pocket.')}</div>{/if}
          {#if flags & 64}<div class="notice"><CircleAlert />{t('The hood covers this area.')}</div>{/if}
          {#each frame?.frames ?? [] as other}
            {#if other.zone !== g.zone && other.flags}
              <button class="other-warning" on:click={() => selectZone(other.zone)}>
                <CircleAlert size={14} />{t('Review placement')} · {t(labels[other.zone])}
              </button>
            {/if}
          {/each}
          <p>{t('Checks include transparent margins. Mockup only.')}</p>
          {#each warnings as i}<p class="notice">{t(messages[i])}</p>{/each}
        {/if}
      </div>
    </div>
    <div class="confirm">
      {#if live && editing}<p>{t('Live waits while you edit. Apply or cancel to resume.')}</p>{/if}
      {#if error}<p role="alert" class="notice">{t(error)}</p>{/if}
      <button
        class="outline transfer"
        aria-label={t('Download print PNG')}
        title={t(labels[g.zone]) + ' · ' + width + ' mm · ' + selected.ppi + ' ppi'}
        on:click={downloadPrint}
        disabled={!ready}
      >
        {#if pending}<LoaderCircle class="spin" />{:else}<Download />{/if} PNG · {t(labels[g.zone])}
      </button>
      <button on:click={close}>{t('Cancel')}</button>
      <button class="primary" disabled={!ready} on:click={savePlacement}>
        <Check />{t('Apply placement')}
      </button>
    </div>
  </div>
</dialog>

<style>
  dialog {
    width: min(1360px, 96vw);
    max-width: 96vw;
    height: min(930px, 94dvh);
    max-height: 94dvh;
    padding: 0;
    overflow: hidden;
  }
  dialog[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }
  .topbar,
  .garment-row,
  .palette,
  .confirm,
  .toolbar,
  .toolbar div,
  .caption,
  .sizes,
  .picker,
  .checks div {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .topbar {
    padding: 12px 16px 12px 22px;
    border-bottom: 1px solid var(--line);
  }
  h3 {
    margin: 0;
    font-size: 16px;
    white-space: nowrap;
  }
  .live {font-size:12px;display:flex;align-items:center;gap:6px;color:var(--accent)}
  @media(max-width:680px){.topbar:has(.live) h3,.topbar:has(.live) .filenameLabel{display:none}.live{margin-right:auto}}
  .topbar :global(> svg) {
    color: var(--accent);
  }
  .filenameLabel {
    margin: 0 auto 0 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--faint);
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 340px;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
  }
  .photo {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-row: span 2;
    min-height: 0;
    min-width: 0;
    background: radial-gradient(ellipse at 42% 34%, #f3f2ef, #d4d3d0);
    color: #353940;
  }
  .toolbar,
  .caption {
    padding: 14px 20px;
    font-size: 12px;
    font-weight: 520;
  }
  .toolbar {
    justify-content: space-between;
  }
  .toolbar div {
    gap: 2px;
    padding: 3px;
    background: #ffffffa8;
    border-radius: 10px;
    box-shadow: 0 2px 6px #0001;
  }
  .toolbar button {
    color: #353940;
    font-size: 12px;
    min-height: 28px;
  }
  .toolbar button:hover,
  .toolbar button[aria-pressed='true'] {
    color: white;
    background: #25292e;
  }
  .caption span {
    margin-left: auto;
  }
  .viewport {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    container-type: size;
  }
  .surface {
    width: min(96cqw, calc(97cqh * var(--aspect)));
    aspect-ratio: var(--aspect);
    position: relative;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .surface:active {
    cursor: grabbing;
  }
  .surface.magnified {
    transform: scale(2);
    transform-origin: var(--origin);
  }
  canvas,
  .marks {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  canvas {
    filter: drop-shadow(0 3px 2px #28201847) drop-shadow(4px 12px 12px #38271826);
  }
  .marks {
    fill: none;
    stroke: #58ffdb;
    stroke-width: 2.5;
    filter: drop-shadow(0 1px 2px #000a);
  }
  .problem {
    stroke: #ff8248;
  }
  .viewport :global(.spin),
  .failure {
    position: absolute;
  }
  .flag {
    position: absolute;
    max-width: 90%;
    bottom: 10px;
    display: flex;
    align-items: center;
    gap: 6px;
    background: #231e18ef;
    color: #ffca8c;
    padding: 7px 12px;
    border-radius: 20px;
    box-shadow: 0 2px 6px #0002;
    pointer-events: none;
  }
  .failure {
    max-width: 300px;
    padding: 16px;
    background: #17191eee;
    color: white;
    border-radius: 10px;
  }
  .inspector {
    min-height: 0;
    overflow: auto;
  }
  .panel {
    grid-template-columns: minmax(0, 1fr);
    padding: 16px 20px;
    display: grid;
    gap: 12px;
    border-bottom: 1px solid var(--line);
  }
  .garment-row,
  .palette {
    justify-content: space-between;
  }
  strong {
    font-size: 14px;
    font-weight: 600;
  }
  .garment-row span,
  .picker,
  summary,
  .checks div {
    font-size: 12px;
    color: #c5cbd2;
  }
  .picker,
  summary {
    cursor: pointer;
  }
  .picker input {
    padding: 0;
    width: 24px;
    height: 24px;
    background: transparent;
    border: 0;
    cursor: pointer;
  }
  .restricted {
    fill: #f4a04833;
    stroke: #f4a048;
    stroke-dasharray: 8 6;
  }
  select {
    min-width: 0;
    max-width: 76%;
    padding: 7px 8px;
    font: inherit;
    color: var(--light);
    background: #14171a;
    border: 1px solid #434951;
    border-radius: 6px;
  }
  .zones {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
  }
  .source-row {
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    display: grid;
    gap: 7px;
    font-size: 12px;
  }
  .source-row div {
    display: flex;
    gap: 6px;
    min-width: 0;
  }
  .source-row select {
    max-width: none;
    flex: 1;
  }
  .source-row input[hidden] {
    display: none;
  }
  .confirm {
    flex-wrap: wrap;
    gap: 6px;
  }
  .confirm p,
  .confirm .transfer {
    width: 100%;
  }
  .confirm .transfer {
    justify-content: center;
  }
  .confirm {
    font-size: 12px;
  }
  .confirm button {
    padding-inline: 7px;
  }
  .remove-row,
  .zones button,
  .other-warning,
  .remove-row button {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .remove-row {
    justify-content: space-between;
  }
  .remove-row button,
  .other-warning {
    font-size: 12px;
  }
  .other-warning {
    color: #f4c080;
  }
  .confirm p {
    margin-right: auto;
    min-width: 0;
  }
  .zones button.placed :global(svg) {
    color: var(--accent);
  }
  .zones button {
    justify-content: flex-start;
    font-size: 12px;
    border: 1px solid #434951;
    white-space: normal;
    padding: 4px 8px;
  }
  .sizes button,
  .zones button {
    width: 100%;
    min-width: 0;
  }
  .sizes {
    gap: 4px;
  }
  .sizes button {
    min-height: 29px;
    padding-inline: 3px;
    border: 1px solid #434951;
  }
  .zones button[aria-pressed='true'],
  .sizes button[aria-pressed='true'] {
    color: var(--accent);
    border-color: #56dfbf99;
    background: #56dfbf11;
  }
  .palette button {
    padding: 0;
    width: 30px;
    min-height: 30px;
    border-radius: 50%;
    border: 1px solid #ffffff3b;
  }
  .palette button[aria-pressed='true'] {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .palette button:focus-visible {
    outline: 2px solid white;
    outline-offset: 4px;
  }
  details {
    margin-top: 5px;
  }
  details .pair {
    margin: 12px 0;
  }
  .pair :global(.input span) {
    white-space: nowrap;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: end;
    gap: 12px;
  }
  .center {
    height: 34px;
  }
  p {
    margin: 0;
    color: #aab1ba;
    font-size: 12px;
    line-height: 1.45;
  }
  .checks {
    border: 0;
    gap: 9px;
  }
  .checks div :global(svg) {
    color: var(--accent);
  }
  .checks div.notice,
  .checks div.notice :global(svg),
  .notice {
    color: #f4c080;
  }
  .confirm {
    justify-content: flex-end;
    padding: 14px 20px;
    border-top: 1px solid var(--line);
  }
  @media (max-width: 820px) {
    .body {
      grid-template-columns: minmax(0, 1fr) 292px;
    }
    .panel {
      padding: 14px;
    }
    .palette {
      gap: 5px;
    }
    .caption,
    .toolbar {
      padding: 10px;
      font-size: 11px;
    }
  }
  @media (max-width: 680px) {
    .body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: 43% minmax(0, 1fr) auto;
    }
    .photo {
      grid-row: span 1;
    }
    .caption {
      display: none;
    }
    .photo {
      grid-template-rows: auto minmax(0, 1fr);
    }
    .topbar {
      padding: 9px;
      gap: 4px;
    }
    .topbar .outline span {
      display: none;
    }
    .filenameLabel {
      visibility: hidden;
    }
    .confirm {
      padding: 10px;
    }
  }
</style>
