///<reference types="svelte" />
;
  import { onMount } from 'svelte'
  import {
    FolderOpen,
    Download,
    Upload,
    Undo2,
    Redo2,
    Save,
    Globe,
    Plus,
    Minus,
    Maximize,
    Hand,
    Pipette,
    Scan,
    ScanLine,
    Contrast,
    SlidersHorizontal,
    ClipboardCheck,
    ChevronRight,
    Link2,
    CircleAlert,
    LoaderCircle,
    X,
    RotateCcw,
    Image as Picture,
    FileImage,
    Columns2,
    ChevronsLeftRight,
    ShieldCheck,
    Layers,
    Ruler,
    Eraser,
    BookMarked,
    Trash2,
  } from '@lucide/svelte'
  import Share from './Share.svelte'
  import { checks, messages } from './share'
  import Field from './Field.svelte'
  import Slider from './Slider.svelte'
  import {
    added,
    addPattern,
    base,
    advance,
    check,
    confirm,
    draftScale,
    finest,
    full,
    heightMM,
    importWidth,
    patternBytes,
    patternOf,
    patternSide,
    shapes,
    stem,
    unconfirmed,
    widthAt,
  } from './model'
  import type { Settings, Shape, DocumentState, Outputs } from './model'
  import { inspectSvg, isProject, load, pack, download } from './files'
  import { applied, builtin, capture, keep, parse, stored } from './recipes'
  import type { Recipe } from './recipes'
  import { readPattern } from './pattern'
  import { translate, issue } from './strings'
  import {
    endpoint,
    hosted,
    token,
    restore,
    persist,
    commitReviewed,
    currentRevision,
    refreshReviewed,
    unreadable,
    startAgain,
  } from './service'
  import Worker from './render.worker?worker&inline'
  import sample from './summit.svg?raw'
function $$render() {


  let lang = 'en'
  let  t = __sveltets_2_invalidate(() => (s: string) => translate(lang, s))
  const icons: Record<Shape, string> = {
    circle: 'M8 3a5 5 0 1 0 .01 0z',
    square: 'M3.5 3.5h9v9h-9z',
    diamond: 'M8 2l6 6-6 6-6-6z',
    rhombus: 'M1 8l7-4 7 4-7 4z',
    ellipse: 'M8 4a6.5 4 0 1 0 .01 0z',
    lines: 'M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z',
    crosshatch: 'M2 4h12v1.6H2zM2 10.4h12V12H2zM4 2h1.6v12H4zM10.4 2H12v12h-1.6z',
    stochastic:
      'M2 2h2v2H2zM8 1h2v2H8zM12 4h2v2h-2zM5 5h2v2H5zM9 7h2v2H9zM1 8h2v2H1zM5 10h2v2H5zM12 10h2v2h-2zM9 13h2v2H9zM2 13h2v2H2z',
    custom: '', // Drawn from the pattern itself.
  }
  let  shapeName = __sveltets_2_invalidate(() => (s: Shape = 'circle') => t(s[0].toUpperCase() + s.slice(1)))
  let  message = __sveltets_2_invalidate(() => (code: string) => issue(lang, code))
  let doc: DocumentState | undefined
  let normalized: string | undefined
  let art: HTMLInputElement
  let file: HTMLInputElement
  let patternFile: HTMLInputElement
  let recipeFile: HTMLInputElement
  let stage: HTMLDivElement
  let after: HTMLCanvasElement
  let before: HTMLCanvasElement
  let modal: HTMLDialogElement
  type Candidate = {
    document: DocumentState
    normalized?: string
    saved: boolean
    preview: Outputs | { blocked: string }
  }
  let pending: Candidate | undefined
  let importing: Worker | undefined
  let loading = false
  let modalKind: 'export' | 'replace' | 'recover' = 'export'
  let rescued = false
  let settings: Settings = base
  let result: Outputs | undefined
  let busy = false,
    exporting = false,
    error = '',
    notice = '',
    problem = '',
    status = '',
    sampleActive = true
  let detail = false,
    picking = false,
    dragFiles = false
  let preview: Worker | undefined, output: Worker | undefined
  let view = 'Processed',
    bg = 'Ink',
    custom = '#b3262e',
    split = 50,
    tab = 'Prepare'
  let zoom = 1,
    panX = 0,
    panY = 0,
    sw = 0,
    sh = 0,
    startX = 0,
    startY = 0
  let panning = false,
    ticket = 0,
    saveSeq = 0,
    loadingSeq = 0
  let timer: ReturnType<typeof setTimeout>,
    toastTimer: ReturnType<typeof setTimeout>,
    saveTimer: ReturnType<typeof setTimeout>
  let documentEpoch = 0
  let initial = true
  let revisionAtReview = -1
  // Document resolution of an SVG without a print size. 0 is not chosen yet, -1 uses the other field.
  let density = 0,
    other = 150
  const inferred = messages[0]
  const choices = ['Original', 'Split', 'Processed']
  const backgrounds = ['Transparent', 'Ink', 'Paper']
  let  ratio = __sveltets_2_invalidate(() => doc ? doc.source.width / doc.source.height : 1)
  let  sizing = __sveltets_2_invalidate(() => doc?.source.px && unconfirmed(doc) ? doc.source.px : 0)
  let  sized = __sveltets_2_invalidate(() => sizing && density ? widthAt(sizing, density < 0 ? other : density) : 0)
  let  mmH = __sveltets_2_invalidate(() => doc ? heightMM(settings, doc.source) : 0)
  let  fitW = __sveltets_2_invalidate(() => Math.max(1, Math.min(sw - 130, (sh - 155) * ratio)))
  let  width = __sveltets_2_invalidate(() => fitW * zoom)
  let  height = __sveltets_2_invalidate(() => width / ratio)
  let  left = __sveltets_2_invalidate(() => (sw - width) / 2 + panX)
  let  top = __sveltets_2_invalidate(() => (sh - height) / 2 + panY - 13)
  let  pxScale = __sveltets_2_invalidate(() => result ? (width * devicePixelRatio) / result.tw : 1)
  let  ppi = __sveltets_2_invalidate(() => doc?.source.type === 'png' ? (doc.source.width * 25.4) / settings.width : Infinity)
  let  warnings = __sveltets_2_invalidate(() => checks(doc, settings, result).map((i) => messages[i]))
  let  controls = __sveltets_2_invalidate(() => doc && !loading && !busy && !error && result && !exporting)
  let  edited = __sveltets_2_invalidate(() => doc && doc.cursor > 0)
  let  all = __sveltets_2_invalidate(() => full(settings))
  let  tones = __sveltets_2_invalidate(() => settings.shadows !== undefined)
  let  stochastic = __sveltets_2_invalidate(() => settings.shape === 'stochastic')
  let  exact = __sveltets_2_invalidate(() => result && result.w === result.tw && result.h === result.th)
  // An enlarged draft turns dots into blocks. Up close, render the screen at full resolution.
  let  zoomed =
    __sveltets_2_invalidate(() => settings.screen &&
    result &&
    width * devicePixelRatio > 1.5 * result.tw * draftScale(result.tw, result.th))
  ;() => {$: if (zoomed && !exact && !busy && !error && !exporting) render()}
  let  markers = __sveltets_2_invalidate(() => Array.from({ length: 11 }, (_, i) => i / 10))
  ;() => {$: if (lang) document.documentElement.lang = lang}

  function toast(text: string) {
    clearTimeout(toastTimer)
    notice = text
    toastTimer = setTimeout(() => (notice = ''), 3600)
  }
  async function example() {
    const d = await load('Summit Trail Club.svg', new TextEncoder().encode(sample))
    return {
      ...d,
      snapshots: [{ ...base, width: 280, screen: true, reduction: 24, angle: 22, fine: true }],
    }
  }
  let channel: BroadcastChannel | undefined
  onMount(() => {
    let stop = false
    if (hosted && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('romy-dtf-revisions')
      channel.onmessage = async ({ data }) => {
        const prior = doc,
          seq = saveSeq
        const clean = () =>
          !stop &&
          !initial &&
          prior === doc &&
          seq === saveSeq &&
          !problem &&
          !exporting &&
          !loading &&
          !pending &&
          !document.querySelector('dialog[open]') &&
          (status === 'Saved locally' || (sampleActive && !status))
        if (!prior || typeof data !== 'string' || !clean()) return
        const next = await refreshReviewed(data, prior, clean).catch(() => undefined)
        if (next && clean()) {
          ++saveSeq
          openDocument(next, normalize(next))
          status = 'Saved locally'
          render(0)
        }
      }
    }
    try {
      lang = (localStorage.getItem('romy-dtf-lang') ?? localStorage.getItem('mdtf-lang')) === 'es' ? 'es' : 'en'
    } catch {}
    attempt(() => (recipes = stored()))
    async function init() {
      let d
      if (hosted)
        try {
          d = await restore()
        } catch (e) {
          const code = (e as Error).message
          problem = code === 'auth' || code === 'stored' ? code : 'unread'
        }
      if (stop) return
      const start = d ?? (await example())
      if (stop) return
      openDocument(start, normalize(start), !d)
      status = hosted && d ? 'Saved locally' : ''
      render(0)
      initial = false
    }
    init().catch(() => {
      error = 'render'
      initial = false
    })
    return () => {
      stop = true
      channel?.close()
      ++loadingSeq
      importing?.terminate()
      preview?.terminate()
      output?.terminate()
      clearTimeout(timer)
      clearTimeout(toastTimer)
      clearTimeout(saveTimer)
    }
  })
  function language() {
    lang = lang === 'en' ? 'es' : 'en'
    try {
      localStorage.setItem('romy-dtf-lang', lang)
    } catch {}
  }
  function openDocument(d: DocumentState, svg: string | undefined, isSample = false) {
    normalized = svg
    documentEpoch++
    doc = d
    settings = d.snapshots[d.cursor]
    sampleActive = isSample
    fit()
    detail = false
    view = 'Processed'
    tab = 'Prepare'
    picking = false
    density = 0
  }

  function accept(candidate: Candidate) {
    // Commit the name, pixels and editable state together. Retire outstanding edits
    // to the old preview only now, so a failed or cancelled import leaves it intact.
    stopPreview()
    openDocument(candidate.document, candidate.normalized)
    busy = false
    if ('blocked' in candidate.preview) {
      before.width = after.width = 0
      result = undefined
      error = candidate.preview.blocked
    } else {
      error = ''
      paint(candidate.preview)
    }
    // A project just read from disk has nothing to save until it is edited.
    if (candidate.saved && !hosted) status = ''
    else saveLater()
  }

  function normalize(d: DocumentState) {
    return d.source.type === 'svg' ? inspectSvg(d.source.bytes).normalized : undefined
  }

  async function upload(f?: File) {
    if (!f || exporting || initial || document.querySelector('dialog[open]')) return
    const seq = ++loadingSeq
    importing?.terminate()
    importing = undefined
    loading = true
    notice = ''
    function finish() {
      importing?.terminate()
      importing = undefined
      loading = false
    }
    function fail(code: string) {
      if (seq !== loadingSeq) return
      finish()
      toast(message(code))
    }
    try {
      if (f.size > 36 * 1024 * 1024) throw Error('size')
      const bytes = new Uint8Array(await f.arrayBuffer())
      const d = await load(f.name, bytes)
      if (seq !== loadingSeq) return
      const svg = normalize(d)
      const worker = (importing = new Worker())
      worker.onerror = () => fail('render')
      worker.onmessage = ({ data }: MessageEvent<Candidate['preview']>) => {
        if (seq !== loadingSeq) return
        if ('error' in data && data.error) return fail(data.error)
        finish()
        const candidate = {
          document: d,
          normalized: svg,
          saved: isProject(bytes),
          preview: data,
        }
        if (doc && (!sampleActive || doc.snapshots.length > 1)) {
          pending = candidate
          modalKind = 'replace'
          modal.showModal()
        } else accept(candidate)
      }
      worker.postMessage({
        id: seq,
        source: d.source,
        settings: d.snapshots[d.cursor],
        pattern: patternOf(d, d.snapshots[d.cursor]),
        normalized: svg,
        mode: 'import',
      })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  function receive(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    upload(input.files?.[0])
    input.value = ''
  }
  function fit() {
    zoom = 1
    panX = panY = 0
  }
  function scale(v: number, x = sw / 2, y = sh / 2 - 13) {
    const next = Math.max(0.1, Math.min(100, v))
    panX = ((panX + sw / 2 - x) * next) / zoom + x - sw / 2
    panY = ((panY + sh / 2 - 13 - y) * next) / zoom + y - sh / 2 + 13
    zoom = next
  }
  function actual() {
    if (!result || busy) return
    if (!exact) {
      detail = true
      render(0)
    }
    fit()
    scale(result.tw / (fitW * devicePixelRatio))
  }
  function handleWheel(e: WheelEvent) {
    e.preventDefault()
    const box = stage.getBoundingClientRect()
    scale(
      zoom * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.003),
      e.clientX - box.left,
      e.clientY - box.top,
    )
  }
  function start(e: PointerEvent) {
    if (!result || e.button !== 0) return
    if (picking) {
      const rect = before.getBoundingClientRect()
      const x = Math.floor(((e.clientX - rect.left) * before.width) / rect.width),
        y = Math.floor(((e.clientY - rect.top) * before.height) / rect.height)
      if (x < 0 || y < 0 || x >= before.width || y >= before.height) {
        toast(message('sample'))
        return
      }
      const pixel = before.getContext('2d')!.getImageData(x, y, 1, 1).data
      if (!pixel[3]) {
        toast(message('sample'))
        return
      }
      const hex = '#' + [...pixel.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')
      change({ color: hex, custom: true })
      picking = false
      view = 'Processed'
      return
    }
    stage.setPointerCapture(e.pointerId)
    panning = true
    startX = e.clientX - panX
    startY = e.clientY - panY
  }
  function move(e: PointerEvent) {
    if (panning) {
      panX = e.clientX - startX
      panY = e.clientY - startY
    }
  }
  async function commitReview(candidate: DocumentState, key: string, id: string, version: string) {
    if (
      !doc ||
      candidate.source !== doc.source ||
      exporting ||
      loading ||
      problem ||
      busy ||
      initial ||
      status === 'Saving…' ||
      status === 'Unsaved changes'
    )
      throw Error('conflict')
    exporting = true
    status = 'Saving…'
    try {
      await commitReviewed(candidate, key, id, version)
      channel?.postMessage(currentRevision())
      doc = candidate
      settings = doc.snapshots[doc.cursor]
      saveSeq++
      status = 'Saved locally'
      render(0)
    } catch (e) {
      status = 'Unsaved changes'
      problem = 'conflict'
      throw e
    } finally {
      exporting = false
    }
  }
  function saveLater(wait = 350) {
    const n = ++saveSeq
    clearTimeout(saveTimer)
    status = 'Unsaved changes'
    // Any other problem needs a decision first, and saving could replace newer or unopened work.
    if (!hosted || (problem && problem !== 'retry')) return
    if (!problem) status = 'Saving…'
    saveTimer = setTimeout(async () => {
      if (!doc) return
      try {
        await persist(doc)
        problem = ''
        if (n === saveSeq) status = 'Saved locally'
      } catch (e) {
        const code = (e as Error).message
        problem = code === 'conflict' ? code : code === 'auth' ? 'expired' : 'retry'
        status = 'Unsaved changes'
        if (n === saveSeq) saveLater(5000)
      }
    }, wait)
  }
  function rescue() {
    if (!unreadable) return
    download(new Blob([unreadable.project]), 'RomyDTF-recovery.mdtf')
    rescued = true
  }
  function discard() {
    startAgain()
    problem = ''
    modal.close()
    if (status === 'Unsaved changes') saveLater()
  }
  function change(delta: Partial<Settings>, replace = false) {
    if (!doc || exporting || initial) return
    const s = check({ ...settings, ...delta })
    if (JSON.stringify(s) === JSON.stringify(settings)) return
    doc = advance(doc, s, replace)
    settings = s
    saveLater()
    render()
  }
  function historyStep(n: number) {
    if (!doc || exporting || !doc.snapshots[doc.cursor + n]) return
    doc = { ...doc, cursor: doc.cursor + n }
    settings = doc.snapshots[doc.cursor]
    saveLater()
    render(0)
  }
  // Every setting that a reset or a recipe has to replace.
  const initialSettings = { ...added, shadows: undefined, highlights: undefined, ...base }
  function reset() {
    if (doc) change({ ...initialSettings, width: importWidth(doc.source) })
  }
  async function loadPattern(f?: File) {
    if (!f || !doc || exporting || initial) return
    const opened = doc.source
    try {
      const text = await readPattern(f)
      // Another design may have been opened while the image was read.
      if (doc.source !== opened || exporting) return
      const [next, pattern] = addPattern(doc, text)
      doc = next
      // A picture needs large upright cells to be recognized.
      change({ shape: 'custom', pattern, angle: 0, lpi: Math.min(settings.lpi, 12) })
    } catch (e) {
      toast(message((e as Error).message))
    }
  }
  function drawPattern(canvas: HTMLCanvasElement, text: string | undefined) {
    const update = (text: string | undefined) => {
      if (!text) return
      const image = new ImageData(patternSide, patternSide)
      // Ink in the color of the other icons, paper transparent.
      patternBytes(text).forEach((grey, i) => image.data.set([157, 166, 177, 255 - grey], 4 * i))
      canvas.getContext('2d')!.putImageData(image, 0, 0)
    }
    update(text)
    return { update }
  }

  let recipes: Recipe[] = []
  let recipeName = ''
  function attempt(action: () => void) {
    try {
      action()
    } catch (e) {
      toast(message((e as Error).message))
    }
  }
  function applyRecipe(recipe: Recipe) {
    if (!doc || exporting || initial) return
    let pattern
    if (recipe.pattern) [doc, pattern] = addPattern(doc, recipe.pattern)
    change({ ...initialSettings, ...applied(recipe, settings), ...(pattern && { pattern }) })
  }
  function saveRecipe() {
    const name = recipeName.trim()
    if (!name || !doc) return
    recipes = keep([capture(name, settings, doc.patterns)])
    recipeName = ''
    toast('Recipe saved')
  }
  async function importRecipes(f?: File) {
    if (!f) return
    const text = f.size > 2_000_000 ? '' : await f.text()
    attempt(() => {
      recipes = keep(parse(text))
      toast('Recipes imported')
    })
  }
  function useDensity() {
    if (sized === settings.width) confirmSize()
    else change({ width: sized })
  }
  function confirmSize() {
    if (!doc || exporting) return
    doc = confirm(doc)
    saveLater()
  }
  function paint(r: Outputs) {
    for (const [c, bytes] of [
      [before, r.before!],
      [after, r.rendered!],
    ] as const) {
      c.width = r.w
      c.height = r.h
      c.getContext('2d')!.putImageData(new ImageData(bytes, r.w, r.h), 0, 0)
    }
    delete r.before
    delete r.rendered
    result = r
  }

  function stopPreview() {
    clearTimeout(timer)
    preview?.terminate()
    preview = undefined
    return ++ticket
  }

  function render(wait = 105) {
    const id = stopPreview()
    busy = true
    error = ''
    timer = setTimeout(() => {
      if (!doc) return
      const worker = (preview = new Worker())
      worker.onerror = () => {
        if (id === ticket) {
          error = 'render'
          busy = false
        }
      }
      worker.onmessage = ({ data: r }: { data: Outputs }) => {
        if (id !== ticket) return
        if (r.error) {
          worker.terminate()
          preview = undefined
          error = r.error
          busy = false
          result = undefined
          return
        }
        paint(r)
        busy = false
        worker.terminate()
        preview = undefined
      }
      worker.postMessage({
        id,
        source: doc.source,
        settings,
        pattern: patternOf(doc, settings),
        normalized,
        mode: detail || zoomed ? 'detail' : 'draft',
      })
    }, wait)
  }
  function review() {
    if (!controls || busy) return
    revisionAtReview = ticket
    modalKind = 'export'
    modal.showModal()
  }
  let cancelOutput: (() => void) | undefined
  async function generate(signal: AbortSignal) {
    if (!doc || exporting || busy || loading || signal.aborted) throw Error('render')
    const worker = (output = new Worker())
    exporting = true
    const name = stem(doc.source.name) + '_' + settings.width + 'mm_' + settings.ppi + 'ppi.png'
    try {
      const file = await new Promise<Blob>((resolve, reject) => {
        cancelOutput = () => reject(Error('cancelled'))
        signal.addEventListener('abort', cancelOutput, { once: true })
        worker.onmessage = ({ data: r }: { data: Outputs }) => {
          if (r.png && r.id === ticket) resolve(new Blob([r.png], { type: 'image/png' }))
          else reject(Error(r.error || 'render'))
        }
        worker.onerror = () => reject(Error('render'))
        worker.postMessage({
          id: ticket,
          source: doc!.source,
          settings,
          pattern: patternOf(doc!, settings),
          normalized,
          mode: 'export',
          token,
          endpoint,
        })
      })
      return () => {
        if (signal.aborted) return
        download(file, name)
        toast('PNG download requested')
      }
    } finally {
      if (cancelOutput) signal.removeEventListener('abort', cancelOutput)
      cancelOutput = undefined
      worker.terminate()
      output = undefined
      exporting = false
    }
  }
  async function exportPNG() {
    if (!doc || exporting || busy || revisionAtReview !== ticket) return
    try {
      const savePNG = await generate(new AbortController().signal)
      savePNG()
    } catch (e) {
      const code = (e as Error).message
      if (code !== 'cancelled') toast(message(code))
    }
    modal.close()
  }
  function cancelExport() {
    cancelOutput?.()
  }
  async function save() {
    if (!doc) return
    try {
      const snapshot = doc
      download(await pack(snapshot), stem(snapshot.source.name) + '.mdtf')
      if (snapshot === doc && !hosted) status = 'Project download requested'
      toast('Project download requested')
    } catch {
      toast(message('save'))
    }
  }
  function keys(e: KeyboardEvent) {
    const mod = e.metaKey || e.ctrlKey,
      k = e.key.toLowerCase(),
      command = mod && ['s', 'o', 'e'].includes(k)
    // Otherwise the browser saves or opens a web page instead of the project.
    if (command) e.preventDefault()
    if (document.querySelector('dialog[open]')) return
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') {
      if (!command) return
      e.target.blur() // Commit the typed value first.
    }
    if (mod && ['z', 'y', 's', 'o', 'e'].includes(k)) {
      e.preventDefault()
      if (k === 's') save()
      if (k === 'o') file.click()
      if (k === 'e') review()
      if (k === 'z' || k === 'y') historyStep(k === 'y' || e.shiftKey ? 1 : -1)
    } else if (!mod && !e.altKey) {
      if (k === 'f') fit()
      if (k === '1') actual()
      if (k === 'c') view = view === 'Split' ? 'Processed' : 'Split'
      if (k === 'escape') picking = false
      if (k === '+' || k === '=') scale(zoom * 1.25)
      if (k === '-') scale(zoom / 1.25)
    }
  }
  function leave(e: BeforeUnloadEvent) {
    if (status === 'Unsaved changes' || status === 'Saving…') {
      e.preventDefault()
      e.returnValue = true
    }
  }
;
async () => {

 { svelteHTML.createElement("svelte:window", {           "on:keydown":keys,"on:beforeunload":leave,"on:dragover":(e) => {
    if (e.dataTransfer?.types.includes('Files')) dragFiles = true
  },"on:dragleave":(e) => {
    if (!e.relatedTarget) dragFiles = false
  },"on:drop":(e) => {
    dragFiles = false
    if (!modal.open) upload(e.dataTransfer?.files[0])
  },});}
 { const $$_input0 = svelteHTML.createElement("input", {         "class":`hidden`,"type":`file`,"accept":`.png,.svg`,"on:change":receive,});art = $$_input0;}
 { const $$_input0 = svelteHTML.createElement("input", {            "class":`hidden`,"type":`file`,"accept":`image/png,image/jpeg,image/webp`,"aria-label":t('Pattern image'),"on:change":(e) => {
    loadPattern(e.currentTarget.files?.[0])
    e.currentTarget.value = ''
  },});patternFile = $$_input0;}
 { const $$_input0 = svelteHTML.createElement("input", {            "class":`hidden`,"type":`file`,"accept":`.json`,"aria-label":t('Recipe file'),"on:change":(e) => {
    importRecipes(e.currentTarget.files?.[0])
    e.currentTarget.value = ''
  },});recipeFile = $$_input0;}
 { const $$_input0 = svelteHTML.createElement("input", {         "class":`hidden`,"type":`file`,"accept":`.mdtf,.svg,.png`,"on:change":receive,});file = $$_input0;}

 { svelteHTML.createElement("header", {});
   { svelteHTML.createElement("div", { "class":`brand`,});
     { svelteHTML.createElement("svg", {       "width":`28`,"height":`27`,"viewBox":`0 0 32 30`,"aria-hidden":`true`,});
       { svelteHTML.createElement("path", {    "fill":`currentColor`,"d":`M1 26 7 4h6L7 26zm9 0L16 4h6l-6 22zm9 0 6-22h6l-6 22z`,});}
     }
    
   }
   { svelteHTML.createElement("div", { "class":`bar sep`,});
     { svelteHTML.createElement("button", {         "class":`outline`,"on:click":() => art.click(),"disabled":initial || exporting,"title":t('PNG or SVG'),});
       { const $$_daolpU3C = __sveltets_2_ensureComponent(Upload); new $$_daolpU3C({ target: __sveltets_2_any(), props: {}});}t('Import');
     }
     { svelteHTML.createElement("button", {         "class":`icon`,"aria-label":t('Open project'),"title":t('Open project') + ' · ⌘O',"on:click":() => file.click(),});
       { const $$_nepOredloF3C = __sveltets_2_ensureComponent(FolderOpen); new $$_nepOredloF3C({ target: __sveltets_2_any(), props: {}});}
     }
     { svelteHTML.createElement("button", {           "class":`icon`,"disabled":!doc,"aria-label":t('Save project'),"title":t('Save project') + ' · ⌘S',"on:click":save,});
       { const $$_evaS3C = __sveltets_2_ensureComponent(Save); new $$_evaS3C({ target: __sveltets_2_any(), props: {}});}
     }
   }
   { svelteHTML.createElement("div", { "class":`bar sep`,});
     { svelteHTML.createElement("button", {           "class":`icon`,"title":t('Undo') + ' · ⌘Z',"aria-label":t('Undo'),"disabled":!edited,"on:click":() => historyStep(-1),});
       { const $$_2odnU3C = __sveltets_2_ensureComponent(Undo2); new $$_2odnU3C({ target: __sveltets_2_any(), props: {}});}
     }
     { svelteHTML.createElement("button", {           "class":`icon`,"title":t('Redo'),"aria-label":t('Redo'),"disabled":!doc || doc.cursor === doc.snapshots.length - 1,"on:click":() => historyStep(1),});
       { const $$_2odeR3C = __sveltets_2_ensureComponent(Redo2); new $$_2odeR3C({ target: __sveltets_2_any(), props: {}});}
     }
   }
   { svelteHTML.createElement("div", { "class":`grow`,}); }
   { svelteHTML.createElement("div", { "class":`bar`,});
    if(hosted && doc && !initial){
      documentEpoch; {
         { const $$_erahS2C = __sveltets_2_ensureComponent(Share); new $$_erahS2C({ target: __sveltets_2_any(), props: {           generate,"commit":commitReview,"canvas":after,lang,"blocked":!!problem,"state":{
            doc,
            sample: sampleActive,
            result,
            busy: busy || loading || exporting,
            error,
            pending: status === 'Saving…' || status === 'Unsaved changes',
            seq: saveSeq + 1,
          },}});}
      }
    }
     { svelteHTML.createElement("button", {     "class":`language`,"on:click":language,"title":t('Language'),});
       { const $$_ebolG3C = __sveltets_2_ensureComponent(Globe); new $$_ebolG3C({ target: __sveltets_2_any(), props: {}});}lang.toUpperCase();
     }
     { svelteHTML.createElement("button", {     "class":`primary`,"on:click":review,"disabled":!controls,}); { const $$_daolnwoD3C = __sveltets_2_ensureComponent(Download); new $$_daolnwoD3C({ target: __sveltets_2_any(), props: {}});}t('Export PNG'); }
   }
 }

 { svelteHTML.createElement("main", {});
   { svelteHTML.createElement("article", {});
     { svelteHTML.createElement("div", { "class":`tools`,});
       { svelteHTML.createElement("div", { "class":`filename`,});
         { const $$_egamIeliF4C = __sveltets_2_ensureComponent(FileImage); new $$_egamIeliF4C({ target: __sveltets_2_any(), props: {}});} { svelteHTML.createElement("strong", {});doc?.source.name ?? 'RomyDTF'; }if(sampleActive){ { svelteHTML.createElement("small", {});
            t('Sample');
           }}
       }
       { svelteHTML.createElement("div", {     "class":`seg`,"aria-label":t('Preview'),"role":`group`,});
          for(let mode of __sveltets_2_ensureArray(choices)){
           { svelteHTML.createElement("button", {      "aria-pressed":view === mode,"on:click":() => {
              picking = false
              view = mode
            },});view === mode;
            if(mode === 'Split'){ { const $$_2snmuloC5C = __sveltets_2_ensureComponent(Columns2); new $$_2snmuloC5C({ target: __sveltets_2_any(), props: {}});}}t(mode);
           }
        }
       }
       { svelteHTML.createElement("div", { "class":`bar`,});
         { svelteHTML.createElement("button", {            "class":`icon`,"title":detail ? t('Switch to draft') : t('Inspect at full resolution'),"aria-label":t('Exact preview'),"aria-pressed":detail,"on:click":() => {
            detail = !detail
            render(0)
          },});detail;
           { const $$_eniLnacS5C = __sveltets_2_ensureComponent(ScanLine); new $$_eniLnacS5C({ target: __sveltets_2_any(), props: {}});}
         }
       }
     }

    
     { const $$_div2 = svelteHTML.createElement("div", {                    "class":`stage`,"on:pointerdown":start,"on:pointermove":move,"on:pointerup":() => (panning = false),"on:pointercancel":() => (panning = false),"on:lostpointercapture":() => (panning = false),"on:wheel":handleWheel,});stage = $$_div2;sw= $$_div2.clientWidth;sh= $$_div2.clientHeight;picking;panning;
      if(doc && sw && sh){
         { svelteHTML.createElement("div", {      "class":`rule horizontal`,});__sveltets_2_ensureType(String, Number, left + 'px');__sveltets_2_ensureType(String, Number, width + 'px');__sveltets_2_ensureType(String, Number, top - 31 + 'px');
             for(let m of __sveltets_2_ensureArray(markers)){let i = 1; { svelteHTML.createElement("i", { });__sveltets_2_ensureType(String, Number, m * 100 + '%');
              if(width > 430 || i % 2 === 0){ { svelteHTML.createElement("em", {});+(settings.width * m).toFixed(1); }}
             }}
         }
         { svelteHTML.createElement("div", {      "class":`rule vertical`,});__sveltets_2_ensureType(String, Number, left - 30 + 'px');__sveltets_2_ensureType(String, Number, height + 'px');__sveltets_2_ensureType(String, Number, top + 'px');
             for(let m of __sveltets_2_ensureArray(markers)){let i = 1; { svelteHTML.createElement("i", { });__sveltets_2_ensureType(String, Number, m * 100 + '%');
              if(height > 400 || i % 2 === 0){ { svelteHTML.createElement("em", {});+(mmH * m).toFixed(1); }}
             }}
         }
      }
       { svelteHTML.createElement("div", {            "class":`sheet`,});bg === 'Transparent';bg === 'Paper';__sveltets_2_ensureType(String, Number, bg === 'Custom' ? custom : null);pxScale > 1.5;__sveltets_2_ensureType(String, Number, left + 'px');__sveltets_2_ensureType(String, Number, top + 'px');__sveltets_2_ensureType(String, Number, width + 'px');__sveltets_2_ensureType(String, Number, height + 'px');!result;
         { const $$_canvas4 = svelteHTML.createElement("canvas", {   "aria-label":t('Original'),});before = $$_canvas4; }
         { svelteHTML.createElement("div", {       "class":`back`,});bg === 'Transparent';bg === 'Paper';__sveltets_2_ensureType(String, Number, bg === 'Custom' ? custom : null);__sveltets_2_ensureType(String, Number, 'inset(0 0 0 ' +
            (picking || view === 'Original' ? 100 : view === 'Split' ? split : 0) +
            '%)');
           { const $$_canvas5 = svelteHTML.createElement("canvas", {   "aria-label":t('Processed'),});after = $$_canvas5; }
         }
        if(view === 'Split' && !picking){
           { svelteHTML.createElement("div", {  "class":`divider`,});__sveltets_2_ensureType(String, Number, split + '%'); { svelteHTML.createElement("div", {}); { const $$_thgiRtfeLsnorvehC6C = __sveltets_2_ensureComponent(ChevronsLeftRight); new $$_thgiRtfeLsnorvehC6C({ target: __sveltets_2_any(), props: {}});} } }
           { svelteHTML.createElement("input", {                "class":`wipe`,"aria-label":t('Drag to compare'),"type":`range`,"min":`0`,"max":`100`,"step":`0.1`,"bind:value":split,"on:pointerdown":undefined,});/*Ωignore_startΩ*/() => split = __sveltets_2_any(null);/*Ωignore_endΩ*/}
        }
         { svelteHTML.createElement("div", { "class":`corners`,}); { svelteHTML.createElement("b", {}); } { svelteHTML.createElement("b", {}); } { svelteHTML.createElement("b", {}); } { svelteHTML.createElement("b", {}); } }
       }
      if(error){ { svelteHTML.createElement("div", {   "class":`canvasError`,"role":`alert`,}); { const $$_trelAelcriC4C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC4C({ target: __sveltets_2_any(), props: {}});}message(error); }}
      if(picking){ { svelteHTML.createElement("div", { "class":`prompt`,});t('Pick a color on the artwork'); }}
       { svelteHTML.createElement("div", {   "class":`floating`,"on:pointerdown":undefined,});
         { svelteHTML.createElement("button", {          "class":`icon`,"title":t('Pan'),"aria-label":t('Pan'),"on:click":() => (picking = false),});!picking;
           { const $$_dnaH5C = __sveltets_2_ensureComponent(Hand); new $$_dnaH5C({ target: __sveltets_2_any(), props: {}});}
         }
         { svelteHTML.createElement("button", {          "class":`icon`,"title":t('Pick from artwork'),"aria-label":t('Pick from artwork'),"on:click":() => (picking = !picking),});picking;
           { const $$_ettepiP5C = __sveltets_2_ensureComponent(Pipette); new $$_ettepiP5C({ target: __sveltets_2_any(), props: {}});}
         }
         { svelteHTML.createElement("div", { "class":`line`,}); }
         { svelteHTML.createElement("button", {         "class":`icon`,"title":t('Zoom out'),"aria-label":t('Zoom out'),"on:click":() => scale(zoom / 1.25),});
           { const $$_suniM5C = __sveltets_2_ensureComponent(Minus); new $$_suniM5C({ target: __sveltets_2_any(), props: {}});}
         }
         { svelteHTML.createElement("button", {     "title":t('Actual pixels') + ' · 1',"class":`zoom`,"on:click":actual,});
          Math.round(pxScale * 100);
         }
         { svelteHTML.createElement("button", {         "class":`icon`,"title":t('Zoom in'),"aria-label":t('Zoom in'),"on:click":() => scale(zoom * 1.25),});
           { const $$_sulP5C = __sveltets_2_ensureComponent(Plus); new $$_sulP5C({ target: __sveltets_2_any(), props: {}});}
         }
         { svelteHTML.createElement("button", {       "class":`icon`,"title":t('Fit') + ' · F',"aria-label":t('Fit'),"on:click":fit,});
           { const $$_ezimixaM5C = __sveltets_2_ensureComponent(Maximize); new $$_ezimixaM5C({ target: __sveltets_2_any(), props: {}});}
         }
         { svelteHTML.createElement("div", { "class":`line`,}); }
          for(let b of __sveltets_2_ensureArray(backgrounds)){
           { svelteHTML.createElement("button", {            "class":`swatch`,"title":t(b),"aria-label":t(b),"aria-pressed":bg === b,"on:click":() => (bg = b),});bg === b;
             { svelteHTML.createElement("span", {  });b === 'Transparent';b === 'Paper'; }
           }
        }
         { svelteHTML.createElement("label", {    "class":`swatch`,"title":t('Custom background'),});bg === 'Custom';
           { svelteHTML.createElement("input", {             "type":`color`,"aria-label":t('Custom background'),"aria-current":bg === 'Custom',"bind:value":custom,"on:click":() => (bg = 'Custom'),"on:input":() => (bg = 'Custom'),});/*Ωignore_startΩ*/() => custom = __sveltets_2_any(null);/*Ωignore_endΩ*/}
           { svelteHTML.createElement("span", {  "class":`custom`,});__sveltets_2_ensureType(String, Number, custom); }
         }
       }
     }

     { svelteHTML.createElement("footer", {});
       { svelteHTML.createElement("div", { "class":`bar`,});
        if(busy || loading){ { const $$_elcriCredaoL4C = __sveltets_2_ensureComponent(LoaderCircle); new $$_elcriCredaoL4C({ target: __sveltets_2_any(), props: {  "class":`spin`,}});}t('Rendering…');}else{ { svelteHTML.createElement("span", {    "class":`dot`,});error || problem; }t(exact ? 'Full resolution' : 'Draft');}
       }
      if(result){ { svelteHTML.createElement("span", {});result.tw.toLocaleString(lang);  result.th.toLocaleString(lang);  }
         { svelteHTML.createElement("span", {   "class":`coverage`,"title":t('Coverage is an alpha estimate, not ink consumption.'),});
          t('Alpha coverage');  { svelteHTML.createElement("b", {});result.coverage.toFixed(1);  }
         }
      }
       { svelteHTML.createElement("div", { "class":`grow`,}); }
       { svelteHTML.createElement("span", {     "class":`local`,"title":t(hosted ? 'Local session' : 'File mode · download a project to keep edits'),});
        t(status || (hosted ? 'Local session' : 'Local file'));
       }
     }
   }
   { svelteHTML.createElement("aside", {});
     { svelteHTML.createElement("nav", {});
       { svelteHTML.createElement("button", {   "on:click":() => (tab = 'Prepare'),});tab === 'Prepare';
         { const $$_latnoziroHsredilS4C = __sveltets_2_ensureComponent(SlidersHorizontal); new $$_latnoziroHsredilS4C({ target: __sveltets_2_any(), props: {}});}t('Prepare');
       }
       { svelteHTML.createElement("button", {      "aria-label":t('Preflight'),"on:click":() => (tab = 'Preflight'),});tab === 'Preflight';
         { const $$_kcehCdraobpilC4C = __sveltets_2_ensureComponent(ClipboardCheck); new $$_kcehCdraobpilC4C({ target: __sveltets_2_any(), props: {}});}t('Preflight'); { svelteHTML.createElement("span", { "class":`count`,});warnings.length + (error ? 1 : 0); }
       }
     }
     { svelteHTML.createElement("div", { "class":`scroll`,});
      if(tab === 'Prepare'){
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {});
             { const $$_reluR5C = __sveltets_2_ensureComponent(Ruler); new $$_reluR5C({ target: __sveltets_2_any(), props: {}});}t('Print size'); { svelteHTML.createElement("span", { "class":`grow`,}); } { svelteHTML.createElement("button", {         "class":`icon tiny`,"title":t('Reset settings'),"aria-label":t('Reset settings'),"on:click":reset,});
               { const $$_wcCetatoR6C = __sveltets_2_ensureComponent(RotateCcw); new $$_wcCetatoR6C({ target: __sveltets_2_any(), props: {}});}
             }
           }
          if(sizing){ { svelteHTML.createElement("div", { "class":`sizing`,});
               { svelteHTML.createElement("p", {});t('This SVG has no print size. Choose the resolution of the original document.'); }
               { svelteHTML.createElement("label", { "class":`field`,});
                 { svelteHTML.createElement("span", {});t('Document resolution'); }
                 { svelteHTML.createElement("span", { "class":`input`,});
                   { svelteHTML.createElement("select", {   "bind:value":density,"aria-label":t('Document resolution'),});/*Ωignore_startΩ*/() => density = __sveltets_2_any(null);/*Ωignore_endΩ*/
                     { svelteHTML.createElement("option", { "value":0,});t('Choose'); }
                      for(let d of __sveltets_2_ensureArray(([72, 96, 300]))){ { svelteHTML.createElement("option", { "value":d,});d;  }}
                     { svelteHTML.createElement("option", { "value":-1,});t('Other'); }
                   }
                 }
               }
              if(density < 0){ { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {             "label":t('Other resolution'),"value":other,"min":1,"max":2400,"unit":`PPI`,"change":(n) => (other = n),}});}}
               { svelteHTML.createElement("div", { "class":`row`,});
                if(sized && (sized < 1 || sized > 2000)){ { svelteHTML.createElement("span", {});message('range'); }
                } else if (sized){ { svelteHTML.createElement("b", {});sized;  heightMM({ ...settings, width: sized }, doc!.source);  }}
                 { svelteHTML.createElement("button", {       "class":`outline`,"on:click":useDensity,"disabled":exporting || sized < 1 || sized > 2000,});
                  t('Use this size');
                 }
               }
             }}
           { svelteHTML.createElement("div", { "class":`fields`,});
             { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {               "label":t('Width'),"value":settings.width,"min":1,"max":2000,"precision":3,"unit":`mm`,"change":(width) => change({ width }),}});}
             { svelteHTML.createElement("span", {   "class":`link`,"title":t('Aspect ratio locked'),}); { const $$_2kniL6C = __sveltets_2_ensureComponent(Link2); new $$_2kniL6C({ target: __sveltets_2_any(), props: {}});} }
             { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {               "label":t('Height'),"value":mmH,"min":1,"max":2000 / ratio,"precision":3,"unit":`mm`,"change":(v) => change({ width: Math.min(2000, Math.max(1, +(v * ratio).toFixed(3))) }),}});}
           }
           { svelteHTML.createElement("div", { "class":`resolution`,});
             { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {             "label":t('Resolution'),"value":settings.ppi,"min":72,"max":1200,"unit":`PPI`,"change":(ppi) => change({ ppi }),}});}
           }
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("details", { "class":`recipes`,});
             { svelteHTML.createElement("summary", {}); { svelteHTML.createElement("h2", {}); { const $$_dekraMkooB7C = __sveltets_2_ensureComponent(BookMarked); new $$_dekraMkooB7C({ target: __sveltets_2_any(), props: {}});}t('Recipes'); } }
             { svelteHTML.createElement("p", {});t('A recipe replaces every setting except print size and resolution. Undo brings them back.'); }
             { svelteHTML.createElement("div", { "class":`list`,});
                for(let recipe of __sveltets_2_ensureArray(builtin)){ { svelteHTML.createElement("button", {     "class":`outline`,"on:click":() => attempt(() => applyRecipe(recipe)),});
                  t(recipe.name);
                 }}
                for(let recipe of __sveltets_2_ensureArray(recipes)){ { svelteHTML.createElement("div", { "class":`row`,});
                   { svelteHTML.createElement("button", {   "class":`outline`,"on:click":() => attempt(() => applyRecipe(recipe)),});
                    recipe.name;
                   }
                   { svelteHTML.createElement("button", {         "class":`icon`,"aria-label":t('Delete recipe') + ' ' + recipe.name,"title":t('Delete recipe'),"on:click":() => attempt(() => (recipes = keep([], recipe.name))),});
                     { const $$_2hsarT8C = __sveltets_2_ensureComponent(Trash2); new $$_2hsarT8C({ target: __sveltets_2_any(), props: {}});}
                   }
                 }}
             }
             { svelteHTML.createElement("form", {   "class":`row`,"on:submit":() => attempt(saveRecipe),});
               { svelteHTML.createElement("span", { "class":`input`,});
                 { svelteHTML.createElement("input", {           "type":`text`,"maxlength":40,"placeholder":t('Recipe name'),"aria-label":t('Recipe name'),"bind:value":recipeName,});/*Ωignore_startΩ*/() => recipeName = __sveltets_2_any(null);/*Ωignore_endΩ*/}
               }
               { svelteHTML.createElement("button", {   "class":`outline`,"disabled":!recipeName.trim(),});t('Save recipe'); }
             }
             { svelteHTML.createElement("div", { "class":`row`,});
               { svelteHTML.createElement("button", {   "class":`outline`,"on:click":() => recipeFile.click(),});t('Import recipes'); }
               { svelteHTML.createElement("button", {       "class":`outline`,"disabled":!recipes.length,"on:click":() =>
                  download(
                    new Blob([JSON.stringify(recipes, null, 2)], { type: 'application/json' }),
                    'RomyDTF-recipes.json',
                  ),});
                t('Export recipes');
               }
             }
             { svelteHTML.createElement("p", {});t('Recipes stay in this browser. Export them to keep a copy or use them elsewhere.'); }
           }
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {}); { const $$_tsartnoC5C = __sveltets_2_ensureComponent(Contrast); new $$_tsartnoC5C({ target: __sveltets_2_any(), props: {}});}t('Knockout'); }
           { svelteHTML.createElement("div", { "class":`knocks`,});
              for(let option of __sveltets_2_ensureArray((['Black', 'White', 'Custom']))){
              const key = option.toLowerCase() as 'black' | 'white' | 'custom';
               { svelteHTML.createElement("button", {      "aria-pressed":settings[key],"on:click":() => change({ [key]: !settings[key] }),});settings[key];
                 { svelteHTML.createElement("span", {  "class":`color`,});__sveltets_2_ensureType(String, Number, key === 'custom' ? settings.color : key); }t(
                  option,
                );
               }
            }
           }
          if(settings.custom){
             { svelteHTML.createElement("div", { "class":`row colorrow`,});
               { svelteHTML.createElement("label", {});
                 { svelteHTML.createElement("input", {         "type":`color`,"aria-label":t('Color to remove'),"value":settings.color,"on:change":(e) => change({ color: e.currentTarget.value }),});}settings.color.toUpperCase();
               }
               { svelteHTML.createElement("button", {       "class":`icon`,"aria-label":t('Pick from artwork'),"on:click":() => (picking = !picking),});
                 { const $$_ettepiP6C = __sveltets_2_ensureComponent(Pipette); new $$_ettepiP6C({ target: __sveltets_2_any(), props: {}});}
               }
             }
          }
           { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {         "label":t('Tolerance'),"value":settings.tolerance,"disabled":!(settings.black || settings.white || settings.custom),"update":(tolerance, r) => change({ tolerance }, r),}});}
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {}); { const $$_resarE5C = __sveltets_2_ensureComponent(Eraser); new $$_resarE5C({ target: __sveltets_2_any(), props: {}});}t('Edges'); }
           { svelteHTML.createElement("div", { "class":`row protect`,});
            t('Clean edge color'); { svelteHTML.createElement("button", {           "class":`toggle`,"role":`switch`,"aria-checked":all.clean,"aria-label":t('Clean edge color'),"on:click":() => change({ clean: !all.clean }),}); }
           }
           { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {       "label":t('Remove faint pixels'),"value":all.edge,"update":(edge, r) => change({ edge }, r),}});}
          if(all.edge){ { svelteHTML.createElement("p", {});t('Pixels below this opacity are removed, also in soft glows.'); }}
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {});
             { svelteHTML.createElement("svg", {       "width":`16`,"height":`16`,"viewBox":`0 0 16 16`,"aria-hidden":`true`,});
                 for(let _ of __sveltets_2_ensureArray(Array(9))){let i = 1; { svelteHTML.createElement("circle", {         "cx":2.5 + (i % 3) * 5.5,"cy":2.5 + Math.floor(i / 3) * 5.5,"fill":`currentColor`,"r":1 + (i % 3) * 0.45,});}}
             }
            t('Halftone'); { svelteHTML.createElement("span", { "class":`grow`,}); } { svelteHTML.createElement("button", {           "class":`toggle`,"role":`switch`,"aria-label":t('Halftone'),"aria-checked":settings.screen,"on:click":() => change({ screen: !settings.screen }),}); }
           }
          if(settings.screen){
             { svelteHTML.createElement("div", { "class":`field`,});
               { svelteHTML.createElement("span", { "class":`row`,});t('Shape'); { svelteHTML.createElement("b", {});shapeName(settings.shape); } }
               { svelteHTML.createElement("div", {     "class":`shapes`,"role":`radiogroup`,"aria-label":t('Shape'),});
                  for(let shape of __sveltets_2_ensureArray(shapes.filter((s) => s !== 'custom' || settings.pattern))){ { svelteHTML.createElement("label", {   "title":shapeName(shape),});
                     { svelteHTML.createElement("input", {           "type":`radio`,"name":`shape`,"aria-label":shapeName(shape),"checked":shape === (settings.shape ?? 'circle'),"on:change":() => change({ shape }),});}
                    if(shape === 'custom'){ {const $$action_0 = __sveltets_2_ensureAction(drawPattern(svelteHTML.mapElementTag('canvas'),(doc && patternOf(doc, settings))));{ svelteHTML.createElement("canvas", __sveltets_2_union($$action_0), {       "width":patternSide,"height":patternSide,}); }}
                    }else{ { svelteHTML.createElement("svg", {   "viewBox":`0 0 16 16`,"aria-hidden":`true`,}); { svelteHTML.createElement("path", {  "d":icons[shape],});} }}
                   }}
               }
             }
             { svelteHTML.createElement("button", {   "class":`outline wide`,"on:click":() => patternFile.click(),});
               { const $$_erutciP5C = __sveltets_2_ensureComponent(Picture); new $$_erutciP5C({ target: __sveltets_2_any(), props: {}});}t(settings.pattern ? 'Replace the pattern image' : 'Use an image as pattern');
             }
            if(settings.shape === 'custom'){ { svelteHTML.createElement("p", {});
                t('Dark areas fill first. Simple marks on a white background work best.');
               }
              if(settings.ppi / settings.lpi < 16){ { svelteHTML.createElement("div", { "class":`alert`,});
                   { const $$_trelAelcriC5C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC5C({ target: __sveltets_2_any(), props: {}});} { svelteHTML.createElement("span", {});t('These cells are too small to recognize the image. Lower the LPI.'); }
                 }}}
            if(!all.shadows && !settings.reduction && !all.highlights && !all.wear){ { svelteHTML.createElement("div", { "class":`alert`,});
                 { const $$_trelAelcriC5C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC5C({ target: __sveltets_2_any(), props: {}});} { svelteHTML.createElement("span", {});
                  t('Solid areas show no pattern at 0% coverage reduction.');
                 } { svelteHTML.createElement("button", {   "class":`outline`,"on:click":() =>
                    change({ reduction: 24, ...(tones && { shadows: 24, highlights: 24 }) }),});
                  t('Use 24%');
                 }
               }}
            if(stochastic){ { svelteHTML.createElement("div", { "class":`fields gap`,});
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {                 "label":t('Dot size'),"unit":`mm`,"value":all.dot,"min":0.05,"max":2,"precision":2,"step":0.05,"change":(dot) => change({ dot }),}});}
               }
            }else{
               { svelteHTML.createElement("div", { "class":`fields gap`,});
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {             "label":t('Frequency'),"unit":`LPI`,"value":settings.lpi,"min":1,"max":200,"change":(lpi) => change({ lpi }),}});}
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {             "label":t('Angle'),"unit":`°`,"value":settings.angle,"min":0,"max":180,"change":(angle) => change({ angle }),}});}
               }
            }
            if(settings.shape === 'crosshatch' && settings.angle !== 45){ { svelteHTML.createElement("button", {     "class":`outline wide`,"on:click":() => change({ angle: 45 }),});
                t('Use 45° for a classic crosshatch');
               }}
          }
          if(tones){
             { svelteHTML.createElement("h3", { "class":`sub`,});t('Coverage reduction'); }
             { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {       "label":t('Shadows'),"value":all.shadows,"update":(shadows, r) => change({ shadows }, r),}});}
             { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {       "label":t('Midtones'),"value":settings.reduction,"update":(reduction, r) => change({ reduction }, r),}});}
             { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {       "label":t('Highlights'),"value":all.highlights,"update":(highlights, r) => change({ highlights }, r),}});}
          }else{
             { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {       "label":t('Coverage reduction'),"value":settings.reduction,"update":(reduction, r) => change({ reduction }, r),}});}
          }
           { svelteHTML.createElement("label", { "class":`check`,});
             { svelteHTML.createElement("input", {       "type":`checkbox`,"checked":tones,"on:change":(e) => {
                const same = e.currentTarget.checked ? settings.reduction : undefined
                change({ shadows: same, highlights: same })
              },});}t('Separate shadows, midtones and highlights');
           }
          if(settings.screen && !stochastic){
             { svelteHTML.createElement("label", { "class":`check`,});
               { svelteHTML.createElement("input", {       "type":`checkbox`,"checked":settings.smooth,"on:change":(e) => change({ smooth: e.currentTarget.checked }),});}t('Smooth edges');
             }
          }
          if(settings.screen){
             { const $$_redilS4C = __sveltets_2_ensureComponent(Slider); new $$_redilS4C({ target: __sveltets_2_any(), props: {      "label":t('Wear'),"value":all.wear,"update":(wear, r) => change({ wear }, r),}});}
            if(all.wear){ { svelteHTML.createElement("div", { "class":`fields gap worn`,});
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {                 "label":t('Patch size'),"unit":`mm`,"value":all.wearSize,"min":0.2,"max":20,"precision":1,"step":0.5,"change":(wearSize) => change({ wearSize }),}});}
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {             "label":t('Variation'),"unit":`#`,"value":all.seed,"min":0,"max":9999,"change":(seed) => change({ seed }),}});}
               }}
          } else if (all.shadows || settings.reduction || all.highlights){ { svelteHTML.createElement("p", {});
              t('Unscreened opacity is reduced continuously.');
             }}
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {}); { const $$_kcehCdleihS5C = __sveltets_2_ensureComponent(ShieldCheck); new $$_kcehCdleihS5C({ target: __sveltets_2_any(), props: {}});}t('Protection'); }
            for(let key of __sveltets_2_ensureArray((['fine', 'glow']))){
            const label = t(key === 'fine' ? 'Fine detail' : 'Glow & neon');
            const active = key === 'fine' ? settings.fine : settings.glow;
             { svelteHTML.createElement("div", { "class":`row protect`,});
              label; { svelteHTML.createElement("button", {           "class":`toggle`,"role":`switch`,"aria-checked":active,"aria-label":label,"on:click":() => change({ [key]: !active }),}); }
             }
            if(key === 'fine' && active){ { svelteHTML.createElement("div", { "class":`detail`,});
                 { const $$_redilS5C = __sveltets_2_ensureComponent(Slider); new $$_redilS5C({ target: __sveltets_2_any(), props: {       "label":t('Protection strength'),"value":all.detail,"update":(detail, r) => change({ detail }, r),}});}
                 { const $$_dleiF5C = __sveltets_2_ensureComponent(Field); new $$_dleiF5C({ target: __sveltets_2_any(), props: {                 "label":t('Stroke width'),"unit":`mm`,"value":all.detailWidth,"min":0.05,"max":2,"precision":2,"step":0.05,"change":(detailWidth) => change({ detailWidth }),}});}
               }}
          }
         }
      }else{
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {}); { const $$_kcehCdraobpilC5C = __sveltets_2_ensureComponent(ClipboardCheck); new $$_kcehCdraobpilC5C({ target: __sveltets_2_any(), props: {}});}t('Print checks'); }
           { svelteHTML.createElement("div", { "class":`row protect`,});
            t('Source'); { svelteHTML.createElement("b", {});doc?.source.type === 'svg' ? 'SVG' : Math.round(ppi) + ' ppi'; }
           }
           { svelteHTML.createElement("div", { "class":`row protect`,});t('Print size'); { svelteHTML.createElement("b", {});settings.width;  +mmH.toFixed(2);  } }
           { svelteHTML.createElement("div", { "class":`row protect`,});t('Resolution'); { svelteHTML.createElement("b", {});settings.ppi;  } }
          if(settings.screen && !stochastic){ { svelteHTML.createElement("div", { "class":`row protect`,});
              t('Screen cell'); { svelteHTML.createElement("b", {});
                (25.4 / settings.lpi).toFixed(3);   (settings.ppi / settings.lpi).toFixed(2); 
               }
             }}
          if(settings.screen && settings.shape !== 'custom' && (all.shadows % 100 || settings.reduction % 100 || all.highlights % 100)){
               for(let mm of __sveltets_2_ensureArray(finest(settings))){let i = 1; { svelteHTML.createElement("div", { "class":`row protect`,});
                t(i ? 'Thinnest gap' : 'Thinnest ink'); { svelteHTML.createElement("b", {});
                  mm.toFixed(2);   ((mm * settings.ppi) / 25.4).toFixed(1); 
                 }
               }}
             { svelteHTML.createElement("p", {});t('Measured in solid areas without protection or wear. Ask your supplier for their limits.'); }
            if(tones && !stochastic){ { svelteHTML.createElement("p", {});
                t('Between two tones the size changes gradually and can be smaller near 0%.');
               }}
          }
           { svelteHTML.createElement("div", { "class":`row protect`,});t('Orientation'); { svelteHTML.createElement("b", {});t('Normal · unmirrored'); } }
          if(error){ { svelteHTML.createElement("div", { "class":`alert red`,}); { const $$_trelAelcriC5C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC5C({ target: __sveltets_2_any(), props: {}});}message(error); }}
            for(let warning of __sveltets_2_ensureArray(warnings)){ { svelteHTML.createElement("div", { "class":`alert`,});
               { const $$_trelAelcriC5C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC5C({ target: __sveltets_2_any(), props: {}});} { svelteHTML.createElement("span", {});t(warning); }if(warning === inferred){ { svelteHTML.createElement("button", {     "class":`outline`,"on:click":confirmSize,});
                  t('Confirm size');
                 }}
             }}
          if(!exact){ { svelteHTML.createElement("p", {});t('This preview is reduced. Fine dots may be hidden.'); }}
           { svelteHTML.createElement("button", {     "class":`outline wide`,"on:click":actual,"disabled":!controls,});
             { const $$_nacS5C = __sveltets_2_ensureComponent(Scan); new $$_nacS5C({ target: __sveltets_2_any(), props: {}});}t('Inspect at full resolution');
           }
         }
         { svelteHTML.createElement("section", {});
           { svelteHTML.createElement("h2", {}); { const $$_sreyaL5C = __sveltets_2_ensureComponent(Layers); new $$_sreyaL5C({ target: __sveltets_2_any(), props: {}});}t('DTF for DTI por Metros'); }
           { svelteHTML.createElement("p", {});t('PNG is RGB. Confirm color conversion and white ink handling with the supplier.'); }
           { svelteHTML.createElement("p", {});t('No supplier sample has been verified.'); }
         }
      }
     }
     { svelteHTML.createElement("button", {     "class":`output`,"on:click":review,"disabled":!controls,});
       { svelteHTML.createElement("span", { "class":`fileicon`,}); { const $$_erutciP4C = __sveltets_2_ensureComponent(Picture); new $$_erutciP4C({ target: __sveltets_2_any(), props: {}});} }
       { svelteHTML.createElement("span", {});
         { svelteHTML.createElement("strong", {});t('Transparent PNG'); } { svelteHTML.createElement("small", {});
            settings.ppi;   t('Individual design');
         }
       } { const $$_thgiRnorvehC3C = __sveltets_2_ensureComponent(ChevronRight); new $$_thgiRnorvehC3C({ target: __sveltets_2_any(), props: {}});}
     }
   }
 }
if(dragFiles){ { svelteHTML.createElement("div", { "class":`drop`,}); { const $$_daolpU1C = __sveltets_2_ensureComponent(Upload); new $$_daolpU1C({ target: __sveltets_2_any(), props: {}});}t('Drop a PNG, SVG or project'); }}
if(notice || problem){ { svelteHTML.createElement("div", {   "class":`toast`,"role":`status`,});
    notice ? t(notice) : message(problem);if(notice){ { svelteHTML.createElement("button", {       "class":`icon`,"aria-label":t('Dismiss'),"on:click":() => (notice = ''),});
         { const $$_X2C = __sveltets_2_ensureComponent(X); new $$_X2C({ target: __sveltets_2_any(), props: {}});}
       }} else if (problem === 'stored'){ { svelteHTML.createElement("button", {     "class":`outline`,"on:click":() => {
          modalKind = 'recover'
          modal.showModal()
        },});
        t('Recover');
       }}
   }}
 { const $$_dialog0 = svelteHTML.createElement("dialog", {     "on:cancel":cancelExport,"on:close":() => {
  if (!modal.open) pending = undefined
},});modal = $$_dialog0;
  if(modalKind === 'replace'){
     { svelteHTML.createElement("h3", {});t('Replace current artwork?'); }
     { svelteHTML.createElement("p", {});t('Save a project copy to keep your current artwork and settings.'); }
     { svelteHTML.createElement("div", { "class":`actions`,});
       { svelteHTML.createElement("button", {  "on:click":() => modal.close(),});t('Cancel'); } { svelteHTML.createElement("button", {     "class":`outline`,"on:click":save,});
        t('Save project');
       }
       { svelteHTML.createElement("button", {     "class":`primary`,"on:click":() => {
          if (pending) accept(pending)
          pending = undefined
          modal.close()
        },});
        t('Replace');
       }
     }
  } else if (modalKind === 'recover'){
     { svelteHTML.createElement("h3", {});t('Recover the saved project'); }
     { svelteHTML.createElement("p", {});t('The saved file is damaged or needs a newer version. Download it before starting again.'); }
     { svelteHTML.createElement("p", {});t('Check that the download finished. Starting again can replace the file immediately.'); }
     { svelteHTML.createElement("div", { "class":`actions`,});
       { svelteHTML.createElement("button", {  "on:click":() => modal.close(),});t('Cancel'); }
       { svelteHTML.createElement("button", {   "class":`outline`,"on:click":rescue,});t('Download file'); }
       { svelteHTML.createElement("button", {     "class":`primary`,"disabled":!rescued,"on:click":discard,});t('Start again'); }
     }
  }else{
     { svelteHTML.createElement("h3", {});t('Export review'); }
     { svelteHTML.createElement("strong", {});doc?.source.name; }
     { svelteHTML.createElement("div", { "class":`summary`,});
       { svelteHTML.createElement("div", { "class":`row`,});t('Print size'); { svelteHTML.createElement("b", {});settings.width;  +mmH.toFixed(3);  } }
       { svelteHTML.createElement("div", { "class":`row`,});t('Output'); { svelteHTML.createElement("b", {});result?.tw;  result?.th;   settings.ppi;  } }
       { svelteHTML.createElement("div", { "class":`row`,});t('Color'); { svelteHTML.createElement("b", {});     } }
       { svelteHTML.createElement("div", { "class":`row`,});t('Orientation'); { svelteHTML.createElement("b", {});t('Normal · unmirrored'); } }
       { svelteHTML.createElement("div", { "class":`row`,});
        t('Halftone'); { svelteHTML.createElement("b", {});
          settings.screen
            ? shapeName(settings.shape) +
              (stochastic ? ` · ${all.dot} mm` : ` · ${settings.lpi} LPI · ${settings.angle}°`) +
              (all.wear ? ` · ${t('Wear')} ${all.wear}%` : '')
            : t('Off');
         }
       }
     }
      for(let warning of __sveltets_2_ensureArray(warnings)){ { svelteHTML.createElement("div", { "class":`alert`,});
         { const $$_trelAelcriC2C = __sveltets_2_ensureComponent(CircleAlert); new $$_trelAelcriC2C({ target: __sveltets_2_any(), props: {}});} { svelteHTML.createElement("span", {});t(warning); }if(warning === inferred){ { svelteHTML.createElement("button", {       "class":`outline`,"disabled":exporting,"on:click":confirmSize,});
            t('Confirm size');
           }}
       }}
     { svelteHTML.createElement("p", {});t('PNG is RGB. Confirm color conversion and white ink handling with the supplier.'); }
     { svelteHTML.createElement("p", {});t('Check the size in the supplier’s builder after upload.'); }
     { svelteHTML.createElement("div", { "class":`actions`,});
       { svelteHTML.createElement("button", {   "on:click":() => {
          cancelExport()
          modal.close()
        },});
        t('Cancel');
       }
       { svelteHTML.createElement("button", {       "class":`primary`,"disabled":exporting || !controls || (exact && result?.visible === 0),"on:click":exportPNG,});
        if(exporting){ { const $$_elcriCredaoL3C = __sveltets_2_ensureComponent(LoaderCircle); new $$_elcriCredaoL3C({ target: __sveltets_2_any(), props: {  "class":`spin`,}});}t('Processing…');}else{ { const $$_daolnwoD3C = __sveltets_2_ensureComponent(Download); new $$_daolnwoD3C({ target: __sveltets_2_any(), props: {}});}t(
            'Download PNG',
          );}
       }
     }
  }
 }
};
return { props: {} as Record<string, never>, exports: {}, bindings: "", slots: {}, events: {'pointerdown':__sveltets_2_mapElementEvent('pointerdown')} }}
const App__SvelteComponent_ = __sveltets_2_isomorphic_component(__sveltets_2_with_any_event($$render()));
/*Ωignore_startΩ*/type App__SvelteComponent_ = InstanceType<typeof App__SvelteComponent_>;
/*Ωignore_endΩ*/export default App__SvelteComponent_;