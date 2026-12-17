<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { Columns2, Download, LoaderCircle, Pencil, Plus, X } from '@lucide/svelte'
  import Worker from './render.worker?worker&inline'
  import { inspectSvg } from './files'
  import { patternOf, type DocumentState, type Outputs } from './model'
  import { objectShapes } from './svgObjects'
  import { finishLabels, layersOf } from './studio'
  import { sizeOf, titleOf, type Design } from './workspace'
  import { issue, translate } from './strings'

  export let lang: string
  export let background: string
  export let custom: string
  export let current: Design
  export let siblings: Design[]
  export let read: (id: number) => Promise<DocumentState>
  export let create: (label: string) => Promise<Design>
  export let choose: (
    item: Design,
    document: DocumentState,
    preview: Outputs,
    review: boolean,
  ) => Promise<void>
  export let close: () => void

  type View = { item: Design; doc: DocumentState; preview: Outputs }
  let panel: HTMLDialogElement
  let nameInput: HTMLInputElement
  let name = ''
  let adding = !siblings.length
  let selected = siblings[0]?.id
  let left: View | undefined
  let right: View | undefined
  let worker: Worker | undefined
  let disposed = false
  let loading = true
  let writing = false
  let error = ''
  $: t = (value: string) => translate(lang, value)
  $: duplicate = [current, ...siblings].some(
    (d) => titleOf(d).localeCompare(name.trim(), 'en', { sensitivity: 'base' }) === 0,
  )
  $: longest = Math.max(left ? width(left) : 0, right ? width(right) : 0)
  function settings(v: View) {
    return v.doc.snapshots[v.doc.cursor]
  }
  function width(v: View) {
    return settings(v).width
  }
  function paint(canvas: HTMLCanvasElement, { preview }: View) {
    canvas.width = preview.w
    canvas.height = preview.h
    if (preview.rendered)
      canvas.getContext('2d')?.putImageData(new ImageData(preview.rendered, preview.w, preview.h), 0, 0)
  }
  async function render(item: Design): Promise<View> {
    const doc = item.doc ?? (await read(item.id))
    if (disposed) throw Error('cancelled')
    const source = doc.source
    const normalized = source.type === 'svg' ? inspectSvg(source.bytes).normalized : undefined
    const settings = doc.snapshots[doc.cursor]
    const job = (worker = new Worker())
    try {
      const preview = await new Promise<Outputs>((resolve, reject) => {
        job.onerror = () => reject(Error('render'))
        job.onmessage = ({ data }: MessageEvent<Outputs>) => {
          if (!data.rendered || !data.before) reject(Error(data.error || 'render'))
          else resolve(data)
        }
        job.postMessage({
          id: 0,
          source,
          settings,
          normalized,
          mode: 'draft',
          objects: objectShapes(normalized, settings.studio),
          pattern: patternOf(doc, settings),
        })
      })
      return { item, doc, preview }
    } finally {
      job.terminate()
      worker = undefined
    }
  }
  function failed(e: unknown) {
    if (e instanceof Error && e.message === 'workspaceFull') {
      error = issue(lang, e.message)
      return
    }
    error =
      e instanceof Error && e.message === 'conflict'
        ? 'This design changed. Close and reopen Variants.'
        : 'Could not load this version. Check it in Workspace.'
  }
  async function compare(id?: number) {
    loading = true
    error = ''
    right = undefined
    try {
      if (!left) left = await render(current)
      const other = siblings.find((d) => d.id === id)
      if (other) right = await render(other)
    } catch (e) {
      failed(e)
    } finally {
      loading = false
    }
  }
  async function open(v: View, review = false) {
    if (writing || loading) return
    writing = true
    try {
      await choose(v.item, v.doc, v.preview, review)
    } catch (e) {
      failed(e)
    } finally {
      writing = false
    }
  }
  async function fork() {
    if (writing || loading || !left || !name.trim() || duplicate) return
    writing = true
    try {
      const copy = await create(name.trim())
      // The copy has the same cursor and source as the rendered left side.
      await choose(copy, left.doc, left.preview, false)
    } catch (e) {
      failed(e)
    } finally {
      writing = false
    }
  }
  async function begin() {
    adding = true
    await tick()
    nameInput.focus()
  }
  onMount(() => {
    panel.showModal()
    if (adding) nameInput.focus()
    void compare(selected)
    return () => {
      disposed = true
      worker?.terminate()
      panel.close()
    }
  })
</script>

<dialog
  bind:this={panel}
  aria-label={t('Variants')}
  on:cancel={(e) => {
    e.preventDefault()
    if (!writing) close()
  }}
>
  <div class="top">
    <Columns2 />
    <h3>{t('Variants')}</h3>
    <div class="grow"></div>
    <div class="tones" role="group" aria-label={t('Background')}>
      {#each ['Ink', 'Paper', 'Transparent', 'Custom'] as color}
        {@const label = t(color === 'Custom' ? 'Custom background' : color)}
        <button
          class="swatch"
          class:active={color === background}
          aria-label={label}
          title={label}
          aria-pressed={color === background}
          on:click={() => (background = color)}
        >
          <span
            class:paper={color === 'Paper'}
            class:checker={color === 'Transparent'}
            style:background-color={color === 'Custom' ? custom : null}
          ></span>
        </button>
      {/each}
    </div>
    <button class="icon" aria-label={t('Close')} disabled={writing} on:click={close}><X /></button>
  </div>
  <div class="toolbar">
    <p>{t('Same scale and background')} · {t('Draft')}</p>
    <div class="grow"></div>
    {#if !adding}<button class="outline" disabled={writing || loading} on:click={begin}>
        <Plus />{t('New variant')}
      </button>{/if}
  </div>
  {#if adding}
    <form on:submit|preventDefault={fork}>
      <label>
        {t('Variant name')}<input
          bind:this={nameInput}
          aria-label={t('Variant name')}
          bind:value={name}
          maxlength="64"
          placeholder={t('e.g. Rose gold')}
        />
      </label>
      <button
        class="primary"
        type="submit"
        disabled={!left || writing || loading || duplicate || !name.trim()}
      >
        {t('Create and edit')}
      </button>
      {#if siblings.length}<button type="button" disabled={writing} on:click={() => (adding = false)}>
          {t('Cancel')}
        </button>{/if}
      <small class:warn={duplicate}>
        {duplicate ? t('Choose a different name.') : t('Copies the current design with its own history.')}
      </small>
    </form>
  {/if}
  {#if error}<p class="warn" role="alert">{t(error)}</p>{/if}
  <div class="pair" class:single={!siblings.length} aria-busy={loading}>
    {#each siblings.length ? [left, right] : [left] as v, i}
      <div class="version">
        <div class="row">
          <b>{i ? 'B' : 'A'}</b>
          {#if i}
            <select
              aria-label={t('Compare with')}
              disabled={loading || writing}
              value={selected}
              on:change={(e) => {
                selected = Number(e.currentTarget.value)
                void compare(selected)
              }}
            >
              {#each siblings as d}
                <option value={d.id}>{titleOf(d)}</option>
              {/each}
            </select>
          {:else}
            <strong title={titleOf(current)}>{titleOf(current)}</strong>
            <small>{t('In editor')}</small>
          {/if}
        </div>
        <div
          class="frame"
          class:checker={background === 'Transparent'}
          class:paper={background === 'Paper'}
          style:background-color={background === 'Custom' ? custom : null}
        >
          {#if v}
            {#key v}
              <canvas
                use:paint={v}
                aria-label={titleOf(v.item)}
                style:width={(width(v) / longest) * 100 + '%'}
                style:height={(width(v) / longest) * 100 + '%'}
              ></canvas>
            {/key}
          {:else if loading}<LoaderCircle class="spin" />{/if}
        </div>
        {#if v}
          {@const fx = layersOf(settings(v).studio)
            .filter((l) => !l.hidden)
            .flatMap(finishLabels)}
          <div class="spec">
            <strong>{sizeOf(v.doc)} · {settings(v).ppi} ppi</strong>
            <small>
              {[fx.map(t).join(' + '), settings(v).screen ? settings(v).lpi + ' LPI' : '']
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <div class="actions">
            <button
              disabled={writing || loading}
              aria-label={t('Edit') + ' ' + titleOf(v.item)}
              on:click={() => open(v)}
            >
              <Pencil />{t('Edit')}
            </button>
            <button
              class="outline"
              disabled={writing || loading}
              aria-label={t('Review PNG') + ' ' + titleOf(v.item)}
              on:click={() => open(v, true)}
            >
              <Download />{t('Review PNG')}
            </button>
          </div>
        {/if}
      </div>
    {/each}
  </div>
</dialog>

<style>
  dialog {
    width: min(1120px, 96vw);
    max-width: 96vw;
    max-height: 94dvh;
    padding: 20px;
  }
  .top,
  .row,
  .toolbar,
  .tones,
  form {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .top {
    border-bottom: 1px solid var(--line);
    padding-bottom: 12px;
  }
  .top :global(svg) {
    width: 19px;
    color: var(--accent);
  }
  h3,
  p {
    margin: 0;
  }
  .tones {
    gap: 3px;
  }
  .toolbar {
    min-height: 54px;
  }
  p,
  small {
    color: var(--faint);
    font-size: 12px;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  .pair.single {
    grid-template-columns: minmax(0, 1fr);
  }
  .version {
    border: 1px solid var(--line);
    background: var(--dark);
    border-radius: 10px;
    overflow: hidden;
    min-width: 0;
  }
  .row {
    padding: 9px 13px;
    height: 52px;
  }
  .row b {
    display: grid;
    place-items: center;
    color: var(--accent);
    background: #244039;
    border-radius: 5px;
    width: 24px;
    height: 24px;
    flex: none;
  }
  strong,
  .spec small {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .row strong {
    flex: 1;
  }
  .frame {
    height: clamp(195px, 45dvh, 540px);
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    padding: 18px;
    background: #101b21;
  }
  canvas {
    display: block;
    object-fit: contain;
    min-width: 0;
    min-height: 0;
  }
  .spec {
    display: grid;
    gap: 4px;
    padding: 14px 14px 0;
    min-height: 53px;
  }
  .actions {
    margin: 0;
    padding: 10px;
    gap: 6px;
    flex-wrap: wrap;
  }
  form {
    flex-wrap: wrap;
    margin-bottom: 16px;
  }
  form label {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  input,
  select {
    color: inherit;
    font: inherit;
    background: #121518;
    border: 1px solid #444d54;
    padding: 7px 10px;
    border-radius: 6px;
    min-width: 0;
  }
  select {
    width: 100%;
  }
  .warn {
    color: #ffbf91;
    margin-bottom: 8px;
  }
  @media (max-width: 680px) {
    dialog {
      padding: 12px;
    }
    .pair {
      grid-template-columns: minmax(0, 1fr);
    }
    .frame {
      height: 26dvh;
    }
    .top,
    .toolbar {
      gap: 5px;
    }
    form label {
      width: 100%;
    }
    input {
      flex: 1;
    }
  }
</style>
