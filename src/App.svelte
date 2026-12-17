<script lang="ts">
  import { onMount, tick } from 'svelte'
  import {
    Shirt,
    FolderOpen,
    LayoutGrid,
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
  import GarmentStudio from './GarmentStudio.svelte'
  import {zones,type Garment} from './garment'
  import {areaDocument} from './garmentCommands'
  import Variants from './Variants.svelte'
  import Workspace from './Workspace.svelte'
  import StudioPanel from './Studio.svelte'
  import { finishLabels, layersOf, maxPoints, type Studio } from './studio'
  import { objectNames, objectShapes } from './svgObjects'
  import { miniature, recent, room, samples, thumbnail, type Design } from './workspace'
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
    catalog, readDesign, organize, copyExample, type Command, type Catalog,
    refreshReviewed, projectAccess, followProject, type ProjectAccess,
    unreadable,
    startAgain,
  } from './service'
  import Worker from './render.worker?worker&inline'
  import sample from './summit.svg?raw'

  let lang = 'en'
  $: t = (s: string) => translate(lang, s)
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
  $: shapeName = (s: Shape = 'circle') => t(s[0].toUpperCase() + s.slice(1))
  $: message = (code: string) => issue(lang, code)
  let doc: DocumentState | undefined
  let normalized: string | undefined
  let art: HTMLInputElement
  let file: HTMLInputElement
  let patternFile: HTMLInputElement
  let recipeFile: HTMLInputElement
  let stage: HTMLDivElement
  let studioPanel: StudioPanel
  let maskCanvas: HTMLCanvasElement | undefined
  let showMask = false
  let sampling = false
  let chosenLayer = 0
  let selectionTool = 'Wand'
  let brushSize = 25
  let trace: number[] = []
  let drawing: number | undefined
  $: effectLayers = layersOf(settings.studio)
  $: activeLayer = Math.max(0, Math.min(chosenLayer, effectLayers.length - 1))
  $: objects = tab === 'Effects' ? objectNames(normalized) : []
  $: freehand = selectionTool === 'Brush' || selectionTool === 'Lasso'
  $: if ((!sampling || !freehand) && trace.length) cancelDrawing()
  $: line = trace.flatMap((v,i) => i % 2 ? [] : [(v / 65535) * width + ',' + (trace[i+1] / 65535) * height]).join(' ')
  let after: HTMLCanvasElement
  let before: HTMLCanvasElement
  let modal: HTMLDialogElement
  type Candidate = {
    document: DocumentState
    normalized?: string
    saved: boolean
    existing?: Design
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
  $: ratio = doc ? doc.source.width / doc.source.height : 1
  $: sizing = doc?.source.px && unconfirmed(doc) ? doc.source.px : 0
  $: sized = sizing && density ? widthAt(sizing, density < 0 ? other : density) : 0
  $: mmH = doc ? heightMM(settings, doc.source) : 0
  $: fitW = Math.max(1, Math.min(sw - 130, (sh - 155) * ratio))
  $: width = fitW * zoom
  $: height = width / ratio
  $: left = (sw - width) / 2 + panX
  $: top = (sh - height) / 2 + panY - 13
  $: pxScale = result ? (width * devicePixelRatio) / result.tw : 1
  $: ppi = doc?.source.type === 'png' ? (doc.source.width * 25.4) / settings.width : Infinity
  $: warnings = checks(doc, settings, result).map((i) => messages[i])
  $: controls = doc && !loading && !busy && !error && result && !exporting
  $: edited = doc && doc.cursor > 0
  $: all = full(settings)
  $: tones = settings.shadows !== undefined
  $: stochastic = settings.shape === 'stochastic'
  $: exact = result && result.w === result.tw && result.h === result.th
  // An enlarged draft turns dots into blocks. Up close, render the screen at full resolution.
  $: zoomed =
    settings.screen &&
    result &&
    width * devicePixelRatio > 1.5 * result.tw * draftScale(result.tw, result.th)
  $: if (zoomed && !exact && !busy && !error && !exporting) render()
  $: markers = Array.from({ length: 11 }, (_, i) => i / 10)
  $: if (lang) document.documentElement.lang = lang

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
  let access: ProjectAccess | undefined
  let channel: BroadcastChannel | undefined
  onMount(() => {
    let stop = false
    let poll: ReturnType<typeof setTimeout>
    async function syncProject() {
      if (stop || !hosted) return
      try {
        const seen = access
        const update = await projectAccess()
        if (stop || access !== seen) return
        access = update
        await applyProjectUpdates(update, () => !stop && !catalogBusy && !comparing && cleanFitting())
      } catch {
        // Access is optional. Ordinary editing and autosave work without the connector.
      } finally {
        if (!stop) poll = setTimeout(syncProject, access?.project || library ? 1500 : 4000)
      }
    }
    if (hosted) void syncProject()
    if (hosted && typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('romy-dtf-revisions')
      channel.onmessage = async ({ data }) => {
        const prior = doc,
          seq = saveSeq
        const clean = () =>
          !stop &&
          !initial &&
          !comparing && !fitting &&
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
      lang =
        (localStorage.getItem('romy-dtf-lang') ?? localStorage.getItem('mdtf-lang')) === 'es' ? 'es' : 'en'
    } catch {}
    attempt(() => (recipes = stored()))
    async function init() {
      let d
      if (hosted)
        try {
          d = await restore()
          const list = await catalog()
          activeId = list.current
          projectNames = list.projects
          activeLabel = list.items.find((i) => i.id === activeId)?.label ?? ''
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
      if (!hosted && location.hash === '#workspace') await browse()
    }
    init().catch(() => {
      error = 'render'
      initial = false
    })
    return () => {
      stop = true
      clearTimeout(poll)
      channel?.close()
      stopThumbnails()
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
    chosenLayer = d.snapshots[d.cursor].studio?.layers?.length ?? 0
    selectionTool = svg ? 'SVG object' : 'Wand'
    documentEpoch++
    doc = d
    settings = d.snapshots[d.cursor]
    sampleActive = isSample
    fit()
    detail = false
    view = 'Processed'
    tab = 'Prepare'
    picking = false
    sampling = showMask = false
    density = 0
  }

  let workspace: Workspace
  let library = false
  let fitting = false
  let fittingEdit=false
  let sharingGarment=false
  let mockup:HTMLCanvasElement|undefined
  let trusted=false
  function cleanFitting() {
    return !fitting || (!fittingEdit && !document.querySelector('dialog[data-garment] input:not([type=checkbox]):focus,dialog[data-garment] select:focus'))
  }
  function showGarment(){
    fittingEdit=false
    mockup=undefined
    fitting=true
  }
  let shirtButton: HTMLButtonElement
  function closeFitting() {
    fitting = false
    fittingEdit=false
    sharingGarment=false
    mockup=undefined
    void tick().then(() => shirtButton.focus())
  }
  async function garmentChoices() {
    if (hosted) {
      await flush()
      if (problem || !fitting) return []
      const list=await catalog()
      if(!fitting)return []
      showCatalog(list)
    }
    const items = !hosted && !designs.length ? samples(!sampleActive) : designs
    return items.filter(item=>!item.trash && item.id!==activeId)
  }
  function applyPlacement(garment: Garment, width: number, prints: NonNullable<DocumentState['prints']>) {
    if (!doc) return
    if(Object.keys(prints).length) doc={...doc,prints}
    change({ garment, width })
    closeFitting()
  }
  let comparing = false
  let variantTrigger: HTMLButtonElement
  let variantBase: Design | undefined
  let siblings: Design[] = []
  async function variants() {
    if (!doc || comparing || library || loading || exporting || problem || document.querySelector('dialog[open]')) return
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    comparing = catalogBusy = true
    try {
      if (hosted) {
        await flush()
        if (problem) throw Error('save')
        showCatalog(await catalog())
      } else {
        if (!designs.length) designs = samples(!sampleActive)
        remember()
      }
      const base = designs.find((item) => item.id === activeId)
      if (!base?.doc) throw Error('catalog')
      siblings = designs.filter((item) => !item.trash && item.id !== activeId &&
        (hosted ? base.asset != null && item.asset === base.asset : item.doc?.source.bytes === base.doc?.source.bytes))
      variantBase = base
    } catch (e) {
      closeVariants()
      toast(message((e as Error).message))
    } finally {
      catalogBusy = false
    }
  }
  function closeVariants() {
    comparing = false
    variantBase = undefined
    siblings = []
    void tick().then(() => variantTrigger.focus())
  }
  async function createVariant(label: string): Promise<Design> {
    const base = variantBase
    if (!base?.doc) throw Error('catalog')
    if (!hosted) {
      if (!room(designs, base.doc)) throw Error('workspaceFull')
      return { id: nextId++, label, project: base.project, portable: false, sample: false }
    }
    // A fresh bundled example has no stored source until its first save.
    if (!base.stored) {
      await persist(base.doc, { id: activeId, project: base.project, existing: true })
      sampleActive = false
      status = 'Saved locally'
      base.stored = true
    }
    await organize('duplicate', activeId, label)
    const list = await catalog()
    const original = list.items.find((row) => row.id === activeId)
    const copy = list.items.find((row) => row.asset === original?.asset && row.label === label &&
      !designs.some((d) => d.id === row.id))
    if (!copy) throw Error('conflict')
    showCatalog(list)
    const created = designs.find((d) => d.id === copy.id)
    if (!created) throw Error('catalog')
    return created
  }
  async function chooseVariant(item: Design, selected: DocumentState, frame: Outputs, exportReview: boolean) {
    const svg = normalize(selected)
    if (hosted) await catalog()
    if (item.id !== activeId) {
      // Check the compared revision before switching. Never overwrite another
      // tab's newer version or export the previous canvas on a failed switch.
      if (hosted) await persist(selected, { id: item.id, project: item.project, existing: true })
      else remember()
      const next = { ...selected }
      activeId = item.id
      activeLabel = item.label ?? ''
      activeProject = item.project
      creatingDesign = false
      portable = item.portable ? next : undefined
      stopPreview()
      ++saveSeq
      openDocument(next, svg)
      busy = false
      error = ''
      paint({ ...frame })
      status = hosted ? 'Saved locally' : item.portable ? '' : 'Unsaved changes'
      designs = recent(designs, { ...item, doc: next })
      remember()
    }
    closeVariants()
    if (exportReview) {
      await tick()
      review()
    }
  }
  let designs: Design[] = []
  let projectNames = ['Coast Club', 'Race Day']
  let activeLabel = ''
  let activeId = 1
  let activeProject = ''
  function newId() {
    const [high, low] = crypto.getRandomValues(new Uint32Array(2))
    return (high & 0x7ffff) * 4294967296 + low + 1
  }
  let creatingDesign = false
  let catalogBusy = false
  let examples: Design[] | undefined
  let generation = 0
  let refresh = 0
  let queue = Promise.resolve()
  let smallWorker: Worker | undefined
  function stopThumbnails() {
    ++generation
    smallWorker?.terminate()
    smallWorker = undefined
    queue = Promise.resolve()
  }
  function requestImage(id: number) {
    const run = generation
    queue = queue
      .then(async () => {
        if (run !== generation || !library || !hosted) return
        const item = designs.find((d) => d.id === id)
        if (!item || item.thumbnail || item.doc || !item.stored) return
        const original = await readDesign(id)
        if (run !== generation || !library) return
        const worker = (smallWorker = new Worker())
        try {
          const image = await thumbnail(original, worker, normalize(original))
          if (run === generation) designs = designs.map((d) => (d.id === id ? { ...d, ...image } : d))
        } finally {
          worker.terminate()
          if (smallWorker === worker) smallWorker = undefined
        }
      })
      .catch(() => {})
  }
  function showCatalog(list: Catalog) {
    stopThumbnails()
    refresh++
    projectNames = list.projects
    const bundled = (examples ??= samples(true))
    const previous = new Map(designs.map((item) => [item.id, item]))
    designs = list.items.map((row) => {
      const sample = !row.stored ? bundled.find((e) => e.id === row.id) : undefined
      const cached = previous.get(row.id)
      return {
        ...sample,
        id: row.id,
        project: row.project,
        favorite: !!row.favorite,
        trash: !!row.trash,
        label: row.label,
        name: row.name ?? sample?.doc?.source.name,
        stored: !!row.stored,
        asset: row.asset,
        thumbnail: sample?.thumbnail ?? cached?.thumbnail,
        original: sample?.original ?? cached?.original,
        size: cached?.size,
        sample: !!sample,
        portable: true,
      }
    })
    activeLabel = designs.find((d) => d.id === activeId)?.label ?? ''
    remember()
  }
  function catalogFailure(e: unknown) {
    const code = (e as Error).message
    if (code === 'auth' || code === 'conflict') problem = code === 'auth' ? 'expired' : code
    libraryError = message('catalog')
  }
  async function modify(op: Command, id: number, value = '') {
    if (catalogBusy || !hosted || loading || saving || problem || !library) return false
    catalogBusy = true
    libraryError = ''
    try {
      const item = designs.find((d) => d.id === id)
      if (op === 'duplicate' && item?.doc && !item.stored) {
        // A bundled sample has no bytes in SQLite until its first edit.
        await copyExample(item.doc, item.project, value)
      } else await organize(op, id, value)
      showCatalog(await catalog())
      return true
    } catch (e) {
      catalogFailure(e)
      return false
    } finally {
      catalogBusy = false
    }
  }
  let nextId = 2
  let folder = ''
  let libraryError = ''
  let portable: DocumentState | undefined
  let trigger: HTMLButtonElement
  $: saving = status === 'Saving…'
  $: unsaved = !hosted && designs.some((d) => d.id !== activeId && !d.portable)

  function remember(justPainted = false) {
    if (!doc) return
    const prior = designs.find((item) => item.id === activeId)
    const valid = (!busy || justPainted) && !error && result
    designs = recent(designs, {
      ...prior,
      id: activeId,
      doc,
      project: prior?.project ?? (sampleActive ? 'Coast Club' : ''),
      sample: sampleActive,
      portable: hosted || doc === portable || (sampleActive && doc.snapshots.length === 1),
      thumbnail: valid ? miniature(after) : undefined,
      original: valid ? miniature(before) : prior?.original,
    })
  }
  async function applyProjectUpdates(update: ProjectAccess, available: () => boolean) {
    const prior = doc, seq = saveSeq
    const clean = () => available() && prior === doc && seq === saveSeq && !initial && !problem &&
      !loading && !pending && !exporting && !writing &&
      !document.querySelector('dialog[open]:not(.desk):not([data-garment])') &&
      !(document.activeElement instanceof HTMLInputElement && !library && !fitting) &&
      (status === 'Saved locally' || (sampleActive && !status))
    if (!prior || !clean()) return false
    const result = await followProject(update, prior, clean)
    if (!result || !clean()) return false
    if (result.next) {
      ++saveSeq
      const garmentChanged=JSON.stringify(settings.garment)!==JSON.stringify(result.next.snapshots[result.next.cursor].garment)
      openDocument(result.next, normalize(result.next))
      if(!library && garmentChanged && settings.garment)showGarment()
      else if(fitting && !settings.garment)closeFitting()
      status = 'Saved locally'
      render(0)
    }
    if (library) {
      designs = []
      showCatalog(result.list)
    }
    return true
  }
  async function browse() {
    if (!doc || library || initial || loading || exporting || document.querySelector('dialog[open]')) return
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    if (!designs.length && !hosted) designs = samples(!sampleActive)
    libraryError = ''
    remember()
    library = true
    catalogBusy = hosted
    await tick()
    await workspace.open()
    if (hosted) {
      try {
        // Finish a pending field edit before looking up the current revision.
        if (status === 'Saving…') await flush()
        if (!problem) {
          // A headless edit may have landed just before the operator opened Workspace.
          const update = await projectAccess().catch(() => undefined)
          if (update) access = update
          if (!update || !(await applyProjectUpdates(update, () => library))) showCatalog(await catalog())
        }
      } catch (e) {
        catalogFailure(e)
      } finally {
        catalogBusy = false
      }
    }
  }
  function returnToCanvas() {
    stopThumbnails()
    library = false
    libraryError = ''
    trigger.focus({ preventScroll: true })
  }
  async function chooseDesign(item: Design, original: boolean) {
    if (catalogBusy || loading) return
    if (!original && item.id === activeId) return workspace.hide()
    if (saving || problem) return
    catalogBusy = true
    try {
      const current = item.doc ?? (await readDesign(item.id))
      if (original) {
        const source = current.source
        upload(undefined, { source, cursor: 0, snapshots: [{ ...base, width: importWidth(source) }] })
      } else upload(undefined, current, item)
    } catch (e) {
      catalogFailure(e)
    } finally {
      catalogBusy = false
    }
  }
  async function downloadDesign(item: Design) {
    try {
      const target = item.doc ?? (await readDesign(item.id))
      download(await pack(target), stem(item.label ? item.label + '.mdtf' : target.source.name) + '.mdtf')
      if (item.doc === doc) {
        portable = item.doc
        if (!hosted) status = 'Project download requested'
      }
      designs = designs.map((d) => (d.id === item.id ? { ...d, portable: true } : d))
      libraryError = t('Project download requested')
    } catch {
      libraryError = message('save')
    }
  }
  function accept(candidate: Candidate) {
    // Commit the name, pixels and editable state together. Retire outstanding edits
    // to the old preview only now, so a failed or cancelled import leaves it intact.
    activeLabel = candidate.existing?.label ?? ''
    if (hosted) {
      activeId = candidate.existing?.id ?? newId()
      creatingDesign = !candidate.existing
      activeProject = candidate.existing?.project ?? (library ? folder : '')
      designs = designs.map((d) => (d.stored ? { ...d, doc: undefined } : d))
    } else if (designs.length) {
      if (!library) remember()
      activeId = candidate.existing?.id ?? nextId++
      designs = recent(
        designs,
        candidate.existing ?? {
          id: activeId,
          project: library ? folder : '',
          doc: candidate.document,
          sample: false,
          portable: candidate.saved,
        },
      )
    }
    if (library) workspace.hide()
    stopPreview()
    openDocument(candidate.document, candidate.normalized, !hosted && candidate.existing?.sample)
    portable = candidate.saved ? candidate.document : undefined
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

  async function upload(f?: File, selected?: DocumentState, existing?: Design) {
    if ((!f && !selected) || exporting || initial || modal.open) return
    if (!library && document.querySelector('dialog[open]')) return
    if (hosted && problem && problem !== 'conflict') return
    if (library && (loading || saving || problem)) return
    libraryError = ''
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
      if (library) libraryError = message(code)
      else toast(message(code))
    }
    try {
      let d: DocumentState
      let saved = existing?.portable ?? false
      if (selected) d = selected
      else if (f) {
        if (f.size > 36 * 1024 * 1024) throw Error('size')
        const bytes = new Uint8Array(await f.arrayBuffer())
        d = await load(f.name, bytes)
        saved = isProject(bytes)
      } else return finish()
      if (!hosted && !existing && designs.length && !room(designs, d)) return fail('workspaceFull')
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
          saved,
          existing,
          preview: data,
        }
        if (doc && (!sampleActive || doc.snapshots.length > 1) && !library) {
          pending = candidate
          modalKind = 'replace'
          modal.showModal()
        } else if (hosted && !library) void confirmImport(candidate)
        else accept(candidate)
      }
      worker.postMessage({
        id: seq,
        source: d.source,
        settings: d.snapshots[d.cursor],
        pattern: patternOf(d, d.snapshots[d.cursor]),
        normalized: svg,
        objects: objectShapes(svg, d.snapshots[d.cursor].studio),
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
  function cancelDrawing() {
    drawing = undefined
    trace = []
  }
  function recordPoint(e: PointerEvent) {
    const rect = before.getBoundingClientRect()
    const axis = (v:number) => Math.round(Math.max(0, Math.min(1, v)) * 65535)
    const x = axis((e.clientX-rect.left)/rect.width)
    const y = axis((e.clientY-rect.top)/rect.height)
    if (trace.at(-2) === x && trace.at(-1) === y) return
    // Keep both ends even during a long drag.
    if (trace.length >= maxPoints*2) trace = trace.filter((_,i) => i % 4 < 2)
    trace = [...trace, x, y]
  }
  function end(e: PointerEvent) {
    panning = false
    if (!trace.length || drawing !== e.pointerId || !sampling || !freehand) return
    recordPoint(e)
    studioPanel.stroke(trace)
    cancelDrawing()
  }
  function start(e: PointerEvent) {
    if (!result || e.button !== 0) return
    if (picking || sampling) {
      if (busy || loading || exporting) return
      const rect = before.getBoundingClientRect()
      const x = Math.floor(((e.clientX - rect.left) * before.width) / rect.width),
        y = Math.floor(((e.clientY - rect.top) * before.height) / rect.height)
      if (x < 0 || y < 0 || x >= before.width || y >= before.height) {
        toast(message('sample'))
        return
      }
      if (sampling && freehand) {
        if (drawing !== undefined) return
        drawing = e.pointerId
        stage.setPointerCapture?.(e.pointerId)
        recordPoint(e)
        return
      }
      const pixel = before.getContext('2d')!.getImageData(x, y, 1, 1).data
      if (!pixel[3]) {
        toast(message('sample'))
        return
      }
      if (sampling) {
        const coordinate = (n: number, side: number) => 1 + Math.floor(((n + 0.5) * 65535) / side)
        studioPanel.pick(
          pixel[0] * 65536 + pixel[1] * 256 + pixel[2],
          coordinate(x, before.width),
          coordinate(y, before.height),
        )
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
    if (trace.length && sampling && freehand && drawing === e.pointerId) recordPoint(e)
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
      library ||
      comparing ||
      !cleanFitting() ||
      status === 'Saving…' ||
      status === 'Unsaved changes'
    )
      throw Error('conflict')
    exporting = true
    status = 'Saving…'
    try {
      await commitReviewed(candidate, key, id, version)
      channel?.postMessage(currentRevision())
      const before = layersOf(settings.studio)
      const after = layersOf(candidate.snapshots[candidate.cursor].studio)
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        cancelDrawing()
        picking = sampling = showMask = false
        chosenLayer = Math.max(0, after.length - 1)
        after.forEach((layer, i) => {
          if (JSON.stringify(layer) !== JSON.stringify(before[i])) chosenLayer = i
        })
      }
      const garmentChanged=JSON.stringify(settings.garment)!==JSON.stringify(candidate.snapshots[candidate.cursor].garment)
      doc = candidate
      if(garmentChanged && candidate.snapshots[candidate.cursor].garment)showGarment()
      else if(fitting && !candidate.snapshots[candidate.cursor].garment)closeFitting()
      view = 'Processed'
      toast(lang === 'es' ? 'Cambio de IA guardado · ⌘Z para deshacer' : 'AI edit saved · ⌘Z to undo')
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
  let writing: Promise<void> | undefined
  function saveLater(wait = 350) {
    ++saveSeq
    clearTimeout(saveTimer)
    status = 'Unsaved changes'
    if (!hosted || (problem && problem !== 'retry')) return
    if (!problem) status = 'Saving…'
    saveTimer = setTimeout(flush, wait)
  }
  async function flush(): Promise<void> {
    clearTimeout(saveTimer)
    while (writing) await writing
    if (
      !hosted ||
      !doc ||
      (problem && problem !== 'retry') ||
      (status !== 'Saving…' && status !== 'Unsaved changes')
    )
      return
    const current = doc,
      n = saveSeq,
      id = activeId
    const job = persist(current, { id, project: activeProject, existing: !creatingDesign })
      .then(() => {
        if (activeId === id) creatingDesign = false
        problem = ''
        if (n === saveSeq) status = 'Saved locally'
      })
      .catch((e: unknown) => {
        const code = (e as Error).message
        problem = code === 'conflict' ? 'conflict' : code === 'auth' ? 'expired' : 'retry'
        status = 'Unsaved changes'
        if (n === saveSeq) saveLater(5000)
      })
    writing = job
    await job
    if (writing === job) writing = undefined
  }
  async function confirmImport(candidate: Candidate) {
    if (hosted) {
      if (problem === 'conflict') {
        // A stale tab may still work on a portable file, never send a write.
        accept(candidate)
        return
      }
      const seq = loadingSeq
      if (status === 'Saving…') {
        loading = true
        try {
          await flush()
        } finally {
          if (seq === loadingSeq) loading = false
        }
      }
      if (seq !== loadingSeq) return
      if (problem || status === 'Unsaved changes' || status === 'Saving…') return
    }
    accept(candidate)
  }
  function rescue() {
    if (!unreadable) return
    download(new Blob([unreadable.project]), 'RomyDTF-recovery.mdtf')
    rescued = true
  }
  function discard() {
    startAgain()
    // Keep an unreadable row available for rescue. Begin in a fresh design.
    activeId = newId()
    creatingDesign = true
    activeProject = ''
    activeLabel = ''
    problem = ''
    modal.close()
    saveLater()
  }
  function switchTab(next: string) {
    if (next !== 'Effects') sampling = showMask = false
    picking = false
    tab = next
    const panel = document.querySelector('aside .scroll')
    if (panel) panel.scrollTop = 0
  }
  function updateStudio(studio: Studio | undefined, overlay: boolean, replace = false, at = activeLayer) {
    if (exporting || loading || initial) return
    picking = sampling = false
    view = 'Processed'
    showMask = overlay && !!studio
    const prior = ticket
    const switched = activeLayer !== at
    chosenLayer = at
    change({ studio }, replace)
    if (prior === ticket && (showMask || switched)) render(0)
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
    sampling = showMask = false
    saveLater()
    render(0)
  }
  // Every setting that a reset or a recipe has to replace.
  const initialSettings = { ...added, shadows: undefined, highlights: undefined, ...base }
  function reset() {
    if (doc) change({ ...initialSettings, studio: undefined, garment: undefined, width: importWidth(doc.source) })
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
    if (maskCanvas && r.overlay && showMask) {
      maskCanvas.width = r.w
      maskCanvas.height = r.h
      maskCanvas.getContext('2d')!.putImageData(new ImageData(r.overlay, r.w, r.h), 0, 0)
    }
    delete r.overlay
    delete r.before
    delete r.rendered
    result = r
    if (library) remember(true)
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
        objects: objectShapes(normalized, settings.studio),
        showMask,
        activeLayer,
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
  async function generate(signal: AbortSignal, area?:number) {
    if (!doc || exporting || busy || loading || signal.aborted) throw Error('render')
    const print=area===undefined?undefined:areaDocument(doc,zones[area])
    const target=print?.source??doc
    const params=print?.settings??settings
    const svg=target===doc?normalized:normalize(target)
    const worker = (output = new Worker())
    exporting = true
    const name = stem(activeLabel ? activeLabel + '.png' : doc.source.name) + '_' + settings.width + 'mm_' + settings.ppi + 'ppi.png'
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
          source:target.source,
          settings:params,
          pattern:patternOf(target,params),
          normalized:svg,
          objects:objectShapes(svg,params.studio),
          mode: 'export',
          token,
          endpoint,
        })
      })
      return {
        file,
        download() {
          if (signal.aborted) return
          download(file, name)
          toast('PNG download requested')
        },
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
      savePNG.download()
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
      download(await pack(snapshot), stem(activeLabel ? activeLabel + '.mdtf' : snapshot.source.name) + '.mdtf')
      if (snapshot === doc) {
        portable = doc
        if (!hosted) status = 'Project download requested'
        designs = designs.map(d => d.doc === snapshot ? {...d,portable:true} : d)
      }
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
    if (comparing || fitting) return
    if (library) {
      if (catalogBusy || document.querySelectorAll('dialog[open]').length > 1) return
      if (mod && k === 'o' && !loading && !modal.open) file.click()
      if (mod && k === 's' && !modal.open) {
        const item = designs.find((d) => d.id === activeId)
        if (item) downloadDesign(item)
      }
      return
    }
    if (mod && e.shiftKey && k === 'h') {
      e.preventDefault()
      browse()
      return
    }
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
      if (k === 'c') {
        sampling = showMask = false
        view = view === 'Split' ? 'Processed' : 'Split'
      }
      if (k === 'escape') { cancelDrawing(); picking = sampling = showMask = false }
      if (k === '+' || k === '=') scale(zoom * 1.25)
      if (k === '-') scale(zoom / 1.25)
    }
  }
  function leave(e: BeforeUnloadEvent) {
    if (catalogBusy || unsaved || status === 'Unsaved changes' || status === 'Saving…') {
      e.preventDefault()
      e.returnValue = true
    }
  }
</script>

<svelte:window
  on:keydown={keys}
  on:beforeunload={leave}
  on:dragover|preventDefault={(e) => {
    if (e.dataTransfer?.types.includes('Files')) dragFiles = true
  }}
  on:dragleave={(e) => {
    if (!e.relatedTarget) dragFiles = false
  }}
  on:drop|preventDefault={(e) => {
    dragFiles = false
    if(fitting || comparing || catalogBusy || (library && document.querySelectorAll('dialog[open]').length>1))return
    if (library && e.dataTransfer && e.dataTransfer.files.length > 1)
      libraryError = t('Import one file at a time.')
    else if (!modal.open) upload(e.dataTransfer?.files[0])
  }}
/>
<input class="hidden" bind:this={art} type="file" accept=".png,.svg" on:change={receive} />
<input
  class="hidden"
  bind:this={patternFile}
  type="file"
  accept="image/png,image/jpeg,image/webp"
  aria-label={t('Pattern image')}
  on:change={(e) => {
    loadPattern(e.currentTarget.files?.[0])
    e.currentTarget.value = ''
  }}
/>
<input
  class="hidden"
  bind:this={recipeFile}
  type="file"
  accept=".json"
  aria-label={t('Recipe file')}
  on:change={(e) => {
    importRecipes(e.currentTarget.files?.[0])
    e.currentTarget.value = ''
  }}
/>
<input class="hidden" bind:this={file} type="file" accept=".mdtf,.svg,.png" on:change={receive} />

<header inert={comparing || fitting}>
  <div class="brand">
    <svg width="28" height="27" viewBox="0 0 32 30" aria-hidden="true">
      <path fill="currentColor" d="M1 26 7 4h6L7 26zm9 0L16 4h6l-6 22zm9 0 6-22h6l-6 22z" />
    </svg>
    RomyDTF
  </div>
  <div class="bar sep">
    <button
      class="outline"
      on:click={() => art.click()}
      disabled={initial || exporting}
      title={t('PNG or SVG')}
    >
      <Upload />{t('Import')}
    </button>
    <button
      class="icon"
      aria-label={t('Open project')}
      title={t('Open project') + ' · ⌘O'}
      on:click={() => file.click()}
    >
      <FolderOpen />
    </button>
    <button
      class="icon"
      disabled={!doc}
      aria-label={t('Save project')}
      title={t('Save project') + ' · ⌘S'}
      on:click={save}
    >
      <Save />
    </button>
  </div>
  <button
    class="workspace-button" bind:this={trigger}
    aria-label={t('Workspace')} title={t('Workspace') + ' · ⌘⇧H'}
    aria-haspopup="dialog" disabled={initial || !doc || exporting || loading} on:click={browse}
  >
    <LayoutGrid/><span>{t('Workspace')}</span>
  </button>
  <button class="workspace-button" bind:this={variantTrigger} aria-haspopup="dialog"
    aria-label={t('Variants')} title={t('Variants')} disabled={!controls || !!problem || comparing} on:click={variants}>
    <Columns2/><span>{t('Variants')}</span>
  </button>
  <button class="workspace-button shirt-button" bind:this={shirtButton} aria-haspopup="dialog"
    aria-label={t('Garment Studio')} title={t('Garment Studio')} disabled={!controls || !!problem || fitting}
    on:click={showGarment}><Shirt/><span>{t('Garment')}</span></button>
  <div class="bar sep">
    <button
      class="icon"
      title={t('Undo') + ' · ⌘Z'}
      aria-label={t('Undo')}
      disabled={!edited}
      on:click={() => historyStep(-1)}
    >
      <Undo2 />
    </button>
    <button
      class="icon"
      title={t('Redo')}
      aria-label={t('Redo')}
      disabled={!doc || doc.cursor === doc.snapshots.length - 1}
      on:click={() => historyStep(1)}
    >
      <Redo2 />
    </button>
  </div>
  <div class="grow"></div>
  <div class="bar">
    {#if hosted && doc && !initial && !library && !comparing && (!fitting || trusted)}
      {#key documentEpoch}
        <Share
          bind:trusted
          {generate}
          commit={commitReview}
          revert={historyStep}
          canvas={after}
          {lang}
          blocked={!!problem}
          state={{
            doc,
            sample: sampleActive,
            result,
            busy: busy || loading || exporting || !!pending || drawing !== undefined,
            error,
            pending: status === 'Saving…' || status === 'Unsaved changes',
            seq: saveSeq + 1,
            garmentBusy:fitting && fittingEdit,
            mockup:fitting && sharingGarment && !fittingEdit ? mockup : undefined,
          }}
        />
      {/key}
    {/if}
    <button class="language" on:click={language} title={t('Language')}>
      <Globe />{lang.toUpperCase()}
    </button>
    <button class="primary" on:click={review} disabled={!controls}><Download />{t('Export PNG')}</button>
  </div>
</header>

<main inert={comparing || fitting}>
  <article>
    <div class="tools">
      <div class="filename">
        <FileImage /><strong title={doc?.source.name}>{activeLabel || doc?.source.name || 'RomyDTF'}</strong>{#if sampleActive}<small>
            {t('Sample')}
          </small>{/if}
      </div>
      <div class="seg" aria-label={t('Preview')} role="group">
        {#each choices as mode}
          <button
            class:chosen={view === mode}
            aria-pressed={view === mode}
            on:click={() => {
              picking = sampling = showMask = false
              view = mode
            }}
          >
            {#if mode === 'Split'}<Columns2 />{/if}{t(mode)}
          </button>
        {/each}
      </div>
      <div class="bar">
        <button
          class="icon"
          class:enabled={detail}
          title={detail ? t('Switch to draft') : t('Inspect at full resolution')}
          aria-label={t('Exact preview')}
          aria-pressed={detail}
          on:click={() => {
            detail = !detail
            render(0)
          }}
        >
          <ScanLine />
        </button>
      </div>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="stage"
      bind:this={stage}
      bind:clientWidth={sw}
      bind:clientHeight={sh}
      class:picking={picking || sampling}
      class:panning
      on:pointerdown={start}
      on:pointermove={move}
      on:pointerup={end}
      on:pointercancel={() => {panning = false; cancelDrawing()}}
      on:lostpointercapture={() => {panning = false; cancelDrawing()}}
      on:wheel|nonpassive={handleWheel}
    >
      {#if doc && sw && sh}
        <div
          class="rule horizontal"
          style:left={left + 'px'}
          style:width={width + 'px'}
          style:top={top - 31 + 'px'}
        >
          {#each markers as m, i}<i style:left={m * 100 + '%'}>
              {#if width > 430 || i % 2 === 0}<em>{+(settings.width * m).toFixed(1)}</em>{/if}
            </i>{/each}
        </div>
        <div
          class="rule vertical"
          style:left={left - 30 + 'px'}
          style:height={height + 'px'}
          style:top={top + 'px'}
        >
          {#each markers as m, i}<i style:top={m * 100 + '%'}>
              {#if height > 400 || i % 2 === 0}<em>{+(mmH * m).toFixed(1)}</em>{/if}
            </i>{/each}
        </div>
      {/if}
      <div
        class="sheet"
        class:checker={bg === 'Transparent'}
        class:paper={bg === 'Paper'}
        style:background-color={bg === 'Custom' ? custom : null}
        class:pixel={pxScale > 1.5}
        style:left={left + 'px'}
        style:top={top + 'px'}
        style:width={width + 'px'}
        style:height={height + 'px'}
        class:waiting={!result}
      >
        <canvas bind:this={before} aria-label={t('Original')}></canvas>
        <div
          class="back"
          class:checker={bg === 'Transparent'}
          class:paper={bg === 'Paper'}
          style:background-color={bg === 'Custom' ? custom : null}
          style:clip-path={'inset(0 0 0 ' +
            (picking || sampling || view === 'Original' ? 100 : view === 'Split' ? split : 0) +
            '%)'}
        >
          <canvas bind:this={after} aria-label={t('Processed')}></canvas>
        </div>
        {#if showMask && settings.studio}
          <canvas bind:this={maskCanvas} class="maskOverlay" hidden={sampling || picking || busy || !!error} aria-label={t('Selection mask')}></canvas>
        {/if}
        {#if sampling && trace.length}
          <svg class="strokePreview" aria-hidden="true" width={width} height={height}>
            <polyline points={line} fill={selectionTool === 'Brush' ? 'none' : '#2affd038'} stroke="#2affd0a8"
              stroke-width={selectionTool === 'Brush' ? Math.min(width,height)*brushSize/500 : 2}
              stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        {/if}
        {#if view === 'Split' && !picking && !sampling}
          <div class="divider" style:left={split + '%'}><div><ChevronsLeftRight /></div></div>
          <input
            class="wipe"
            aria-label={t('Drag to compare')}
            type="range"
            min="0"
            max="100"
            step="0.1"
            bind:value={split}
            on:pointerdown|stopPropagation
          />
        {/if}
        <div class="corners"><b></b><b></b><b></b><b></b></div>
      </div>
      {#if error}<div class="canvasError" role="alert"><CircleAlert />{message(error)}</div>{/if}
      {#if picking || sampling}<div class="prompt">{t(sampling && freehand ? 'Drag to select · Esc to cancel' : 'Pick a color on the artwork')}</div>
      {:else if showMask && settings.studio}<div class="prompt">{t('Selection mask · preview only')}</div>{/if}
      <div class="floating" on:pointerdown|stopPropagation>
        <button
          class="icon"
          class:enabled={!picking && !sampling}
          title={t('Pan')}
          aria-label={t('Pan')}
          on:click={() => (picking = sampling = false)}
        >
          <Hand />
        </button>
        <button
          class="icon"
          class:enabled={picking}
          title={t('Pick from artwork')}
          aria-label={t('Pick from artwork')}
          on:click={() => { sampling = showMask = false; picking = !picking }}
        >
          <Pipette />
        </button>
        <div class="line"></div>
        <button
          class="icon"
          title={t('Zoom out')}
          aria-label={t('Zoom out')}
          on:click={() => scale(zoom / 1.25)}
        >
          <Minus />
        </button>
        <button title={t('Actual pixels') + ' · 1'} class="zoom" on:click={actual}>
          {Math.round(pxScale * 100)}%
        </button>
        <button
          class="icon"
          title={t('Zoom in')}
          aria-label={t('Zoom in')}
          on:click={() => scale(zoom * 1.25)}
        >
          <Plus />
        </button>
        <button class="icon" title={t('Fit') + ' · F'} aria-label={t('Fit')} on:click={fit}>
          <Maximize />
        </button>
        <div class="line"></div>
        {#each backgrounds as b}
          <button
            class="swatch"
            class:active={bg === b}
            title={t(b)}
            aria-label={t(b)}
            aria-pressed={bg === b}
            on:click={() => (bg = b)}
          >
            <span class:checker={b === 'Transparent'} class:paper={b === 'Paper'}></span>
          </button>
        {/each}
        <label class="swatch" class:active={bg === 'Custom'} title={t('Custom background')}>
          <input
            type="color"
            aria-label={t('Custom background')}
            aria-current={bg === 'Custom'}
            bind:value={custom}
            on:click={() => (bg = 'Custom')}
            on:input={() => (bg = 'Custom')}
          />
          <span class="custom" style:--custom={custom}></span>
        </label>
      </div>
    </div>

    <footer>
      <div class="bar">
        {#if busy || loading}<LoaderCircle class="spin" />{t('Rendering…')}{:else}<span
            class="dot"
            class:fault={error || problem}
          ></span>{t(exact ? 'Full resolution' : 'Draft')}{/if}
      </div>
      {#if result}<span>{result.tw.toLocaleString(lang)} × {result.th.toLocaleString(lang)} px</span>
        <span class="coverage" title={t('Coverage is an alpha estimate, not ink consumption.')}>
          {t('Alpha coverage')} <b>{result.coverage.toFixed(1)}%</b>
        </span>
      {/if}
      <div class="grow"></div>
      <span
        class="local"
        title={t(hosted ? 'Local session' : 'File mode · download a project to keep edits')}
      >
        {t(status || (hosted ? 'Local session' : 'Local file'))}
      </span>
    </footer>
  </article>
  <aside>
    <nav>
      <button class:current={tab === 'Prepare'} on:click={() => switchTab('Prepare')}>
        <SlidersHorizontal />{t('Prepare')}
      </button>
      <button class:current={tab === 'Effects'} on:click={() => switchTab('Effects')}>
        <Layers />{t('Effects')}
      </button>
      <button
        aria-label={t('Preflight')}
        class:current={tab === 'Preflight'}
        on:click={() => switchTab('Preflight')}
      >
        <ClipboardCheck />{t('Preflight')}<span class="count">{warnings.length + (error ? 1 : 0)}</span>
      </button>
    </nav>
    <div class="scroll">
      {#if tab === 'Prepare'}
        <section>
          <h2>
            <Ruler />{t('Print size')}<span class="grow"></span><button
              class="icon tiny"
              title={t('Reset settings')}
              aria-label={t('Reset settings')}
              on:click={reset}
            >
              <RotateCcw />
            </button>
          </h2>
          {#if sizing}<div class="sizing">
              <p>{t('This SVG has no print size. Choose the resolution of the original document.')}</p>
              <label class="field">
                <span>{t('Document resolution')}</span>
                <span class="input">
                  <select bind:value={density} aria-label={t('Document resolution')}>
                    <option value={0}>{t('Choose')}</option>
                    {#each [72, 96, 300] as d}<option value={d}>{d} ppi</option>{/each}
                    <option value={-1}>{t('Other')}</option>
                  </select>
                </span>
              </label>
              {#if density < 0}<Field
                  label={t('Other resolution')}
                  value={other}
                  min={1}
                  max={2400}
                  unit="PPI"
                  change={(n) => (other = n)}
                />{/if}
              <div class="row">
                {#if sized && (sized < 1 || sized > 2000)}<span>{message('range')}</span>
                {:else if sized}<b>{sized} × {heightMM({ ...settings, width: sized }, doc!.source)} mm</b>{/if}
                <button
                  class="outline"
                  on:click={useDensity}
                  disabled={exporting || sized < 1 || sized > 2000}
                >
                  {t('Use this size')}
                </button>
              </div>
            </div>{/if}
          <div class="fields">
            <Field
              label={t('Width')}
              value={settings.width}
              min={1}
              max={2000}
              precision={3}
              unit="mm"
              change={(width) => change({ width })}
            />
            <span class="link" title={t('Aspect ratio locked')}><Link2 /></span>
            <Field
              label={t('Height')}
              value={mmH}
              min={1}
              max={2000 / ratio}
              precision={3}
              unit="mm"
              change={(v) => change({ width: Math.min(2000, Math.max(1, +(v * ratio).toFixed(3))) })}
            />
          </div>
          <div class="resolution">
            <Field
              label={t('Resolution')}
              value={settings.ppi}
              min={72}
              max={1200}
              unit="PPI"
              change={(ppi) => change({ ppi })}
            />
          </div>
        </section>
        <section>
          <details class="recipes">
            <summary><h2><BookMarked />{t('Recipes')}</h2></summary>
            <p>{t('Recipes keep the size, resolution and selection effects.')}</p>
            <div class="list">
              {#each builtin as recipe}<button
                  class="outline"
                  on:click={() => attempt(() => applyRecipe(recipe))}
                >
                  {t(recipe.name)}
                </button>{/each}
              {#each recipes as recipe}<div class="row">
                  <button class="outline" on:click={() => attempt(() => applyRecipe(recipe))}>
                    {recipe.name}
                  </button>
                  <button
                    class="icon"
                    aria-label={t('Delete recipe') + ' ' + recipe.name}
                    title={t('Delete recipe')}
                    on:click={() => attempt(() => (recipes = keep([], recipe.name)))}
                  >
                    <Trash2 />
                  </button>
                </div>{/each}
            </div>
            <form class="row" on:submit|preventDefault={() => attempt(saveRecipe)}>
              <span class="input">
                <input
                  type="text"
                  maxlength="40"
                  placeholder={t('Recipe name')}
                  aria-label={t('Recipe name')}
                  bind:value={recipeName}
                />
              </span>
              <button class="outline" disabled={!recipeName.trim()}>{t('Save recipe')}</button>
            </form>
            <div class="row">
              <button class="outline" on:click={() => recipeFile.click()}>{t('Import recipes')}</button>
              <button
                class="outline"
                disabled={!recipes.length}
                on:click={() =>
                  download(
                    new Blob([JSON.stringify(recipes, null, 2)], { type: 'application/json' }),
                    'RomyDTF-recipes.json',
                  )}
              >
                {t('Export recipes')}
              </button>
            </div>
            <p>{t('Recipes stay in this browser. Export them to keep a copy or use them elsewhere.')}</p>
          </details>
        </section>
        <section>
          <h2><Contrast />{t('Knockout')}</h2>
          <div class="knocks">
            {#each ['Black', 'White', 'Custom'] as option}
              {@const key = option.toLowerCase() as 'black' | 'white' | 'custom'}
              <button
                class:active={settings[key]}
                aria-pressed={settings[key]}
                on:click={() => change({ [key]: !settings[key] })}
              >
                <span class="color" style:background={key === 'custom' ? settings.color : key}></span>{t(
                  option,
                )}
              </button>
            {/each}
          </div>
          {#if settings.custom}
            <div class="row colorrow">
              <label>
                <input
                  type="color"
                  aria-label={t('Color to remove')}
                  value={settings.color}
                  on:change={(e) => change({ color: e.currentTarget.value })}
                />{settings.color.toUpperCase()}
              </label>
              <button
                class="icon"
                aria-label={t('Pick from artwork')}
                on:click={() => { sampling = showMask = false; picking = !picking }}
              >
                <Pipette />
              </button>
            </div>
          {/if}
          <Slider
            label={t('Tolerance')}
            value={settings.tolerance}
            disabled={!(settings.black || settings.white || settings.custom)}
            update={(tolerance, r) => change({ tolerance }, r)}
          />
        </section>
        <section>
          <h2><Eraser />{t('Edges')}</h2>
          <div class="row protect">
            {t('Clean edge color')}<button
              class="toggle"
              role="switch"
              aria-checked={all.clean}
              aria-label={t('Clean edge color')}
              on:click={() => change({ clean: !all.clean })}
            ></button>
          </div>
          <Slider
            label={t('Remove faint pixels')}
            value={all.edge}
            update={(edge, r) => change({ edge }, r)}
          />
          {#if all.edge}<p>{t('Pixels below this opacity are removed, also in soft glows.')}</p>{/if}
        </section>
        <section>
          <h2>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              {#each Array(9) as _, i}<circle
                  cx={2.5 + (i % 3) * 5.5}
                  cy={2.5 + Math.floor(i / 3) * 5.5}
                  fill="currentColor"
                  r={1 + (i % 3) * 0.45}
                />{/each}
            </svg>
            {t('Halftone')}<span class="grow"></span><button
              class="toggle"
              role="switch"
              aria-label={t('Halftone')}
              aria-checked={settings.screen}
              on:click={() => change({ screen: !settings.screen })}
            ></button>
          </h2>
          {#if settings.screen}
            <div class="field">
              <span class="row">{t('Shape')}<b>{shapeName(settings.shape)}</b></span>
              <div class="shapes" role="radiogroup" aria-label={t('Shape')}>
                {#each shapes.filter((s) => s !== 'custom' || settings.pattern) as shape}<label
                    title={shapeName(shape)}
                  >
                    <input
                      type="radio"
                      name="shape"
                      aria-label={shapeName(shape)}
                      checked={shape === (settings.shape ?? 'circle')}
                      on:change={() => change({ shape })}
                    />
                    {#if shape === 'custom'}<canvas
                        width={patternSide}
                        height={patternSide}
                        use:drawPattern={doc && patternOf(doc, settings)}
                      ></canvas>
                    {:else}<svg viewBox="0 0 16 16" aria-hidden="true"><path d={icons[shape]} /></svg>{/if}
                  </label>{/each}
              </div>
            </div>
            <button class="outline wide" on:click={() => patternFile.click()}>
              <Picture />{t(settings.pattern ? 'Replace the pattern image' : 'Use an image as pattern')}
            </button>
            {#if settings.shape === 'custom'}<p>
                {t('Dark areas fill first. Simple marks on a white background work best.')}
              </p>
              {#if settings.ppi / settings.lpi < 16}<div class="alert">
                  <CircleAlert /><span>{t('These cells are too small to recognize the image. Lower the LPI.')}</span>
                </div>{/if}{/if}
            {#if !all.shadows && !settings.reduction && !all.highlights && !all.wear}<div class="alert">
                <CircleAlert /><span>
                  {t('Solid areas show no pattern at 0% coverage reduction.')}
                </span><button class="outline" on:click={() =>
                    change({ reduction: 24, ...(tones && { shadows: 24, highlights: 24 }) })}>
                  {t('Use 24%')}
                </button>
              </div>{/if}
            {#if stochastic}<div class="fields gap">
                <Field
                  label={t('Dot size')}
                  unit="mm"
                  value={all.dot}
                  min={0.05}
                  max={2}
                  precision={2}
                  step={0.05}
                  change={(dot) => change({ dot })}
                />
              </div>
            {:else}
              <div class="fields gap">
                <Field
                  label={t('Frequency')}
                  unit="LPI"
                  value={settings.lpi}
                  min={1}
                  max={200}
                  change={(lpi) => change({ lpi })}
                />
                <Field
                  label={t('Angle')}
                  unit="°"
                  value={settings.angle}
                  min={0}
                  max={180}
                  change={(angle) => change({ angle })}
                />
              </div>
            {/if}
            {#if settings.shape === 'crosshatch' && settings.angle !== 45}<button
                class="outline wide"
                on:click={() => change({ angle: 45 })}
              >
                {t('Use 45° for a classic crosshatch')}
              </button>{/if}
          {/if}
          {#if tones}
            <h3 class="sub">{t('Coverage reduction')}</h3>
            <Slider
              label={t('Shadows')}
              value={all.shadows}
              update={(shadows, r) => change({ shadows }, r)}
            />
            <Slider
              label={t('Midtones')}
              value={settings.reduction}
              update={(reduction, r) => change({ reduction }, r)}
            />
            <Slider
              label={t('Highlights')}
              value={all.highlights}
              update={(highlights, r) => change({ highlights }, r)}
            />
          {:else}
            <Slider
              label={t('Coverage reduction')}
              value={settings.reduction}
              update={(reduction, r) => change({ reduction }, r)}
            />
          {/if}
          <label class="check">
            <input
              type="checkbox"
              checked={tones}
              on:change={(e) => {
                const same = e.currentTarget.checked ? settings.reduction : undefined
                change({ shadows: same, highlights: same })
              }}
            />{t('Separate shadows, midtones and highlights')}
          </label>
          {#if settings.screen && !stochastic}
            <label class="check">
              <input
                type="checkbox"
                checked={settings.smooth}
                on:change={(e) => change({ smooth: e.currentTarget.checked })}
              />{t('Smooth edges')}
            </label>
          {/if}
          {#if settings.screen}
            <Slider label={t('Wear')} value={all.wear} update={(wear, r) => change({ wear }, r)} />
            {#if all.wear}<div class="fields gap worn">
                <Field
                  label={t('Patch size')}
                  unit="mm"
                  value={all.wearSize}
                  min={0.2}
                  max={20}
                  precision={1}
                  step={0.5}
                  change={(wearSize) => change({ wearSize })}
                />
                <Field
                  label={t('Variation')}
                  unit="#"
                  value={all.seed}
                  min={0}
                  max={9999}
                  change={(seed) => change({ seed })}
                />
              </div>{/if}
          {:else if all.shadows || settings.reduction || all.highlights}<p>
              {t('Unscreened opacity is reduced continuously.')}
            </p>{/if}
        </section>
        <section>
          <h2><ShieldCheck />{t('Protection')}</h2>
          {#each ['fine', 'glow'] as key}
            {@const label = t(key === 'fine' ? 'Fine detail' : 'Glow & neon')}
            {@const active = key === 'fine' ? settings.fine : settings.glow}
            <div class="row protect">
              {label}<button
                class="toggle"
                role="switch"
                aria-checked={active}
                aria-label={label}
                on:click={() => change({ [key]: !active })}
              ></button>
            </div>
            {#if key === 'fine' && active}<div class="detail">
                <Slider
                  label={t('Protection strength')}
                  value={all.detail}
                  update={(detail, r) => change({ detail }, r)}
                />
                <Field
                  label={t('Stroke width')}
                  unit="mm"
                  value={all.detailWidth}
                  min={0.05}
                  max={2}
                  precision={2}
                  step={0.05}
                  change={(detailWidth) => change({ detailWidth })}
                />
              </div>{/if}
          {/each}
        </section>
      {:else if tab === 'Effects'}
        <StudioPanel bind:this={studioPanel} {lang} {result} {busy}
          {activeLayer} {objects} {normalized} bind:tool={selectionTool} bind:size={brushSize}
          studio={settings.studio} disabled={loading || exporting || initial}
          bind:picking={sampling} mask={showMask} update={updateStudio}
          toggleMask={() => {
            sampling = picking = false
            view = 'Processed'
            showMask = !showMask
            if (showMask) render(0)
          }} />
      {:else}
        <section>
          <h2><ClipboardCheck />{t('Print checks')}</h2>
          {#each effectLayers as layer, i}
            {#if !layer.hidden && layer.finish !== 'none'}
              <div class="row protect">{t('Layer')} {i+1}<b>{finishLabels(layer).map(t).join(' + ')}</b></div>
            {/if}
          {/each}
          {#if settings.studio}
            {#if result && !result.selected}<p role="alert">{t('Nothing selected. Check the sample or tolerance.')}</p>{/if}
            {#if !exact}<p>{t('Check the mask at full resolution before printing.')}</p>{/if}
          {/if}
          <div class="row protect">
            {t('Source')}<b>{doc?.source.type === 'svg' ? 'SVG' : Math.round(ppi) + ' ppi'}</b>
          </div>
          <div class="row protect">{t('Print size')}<b>{settings.width} × {+mmH.toFixed(2)} mm</b></div>
          <div class="row protect">{t('Resolution')}<b>{settings.ppi} ppi</b></div>
          {#if settings.screen && !stochastic}<div class="row protect">
              {t('Screen cell')}<b>
                {(25.4 / settings.lpi).toFixed(3)} mm · {(settings.ppi / settings.lpi).toFixed(2)} px
              </b>
            </div>{/if}
          {#if settings.screen && settings.shape !== 'custom' && (all.shadows % 100 || settings.reduction % 100 || all.highlights % 100)}
            {#each finest(settings) as mm, i}<div class="row protect">
                {t(i ? 'Thinnest gap' : 'Thinnest ink')}<b>
                  {mm.toFixed(2)} mm · {((mm * settings.ppi) / 25.4).toFixed(1)} px
                </b>
              </div>{/each}
            <p>{t('Measured in solid areas without protection or wear. Check the minimum printable dot and gap.')}</p>
            {#if tones && !stochastic}<p>
                {t('Between two tones the size changes gradually and can be smaller near 0%.')}
              </p>{/if}
          {/if}
          <div class="row protect">{t('Orientation')}<b>{t('Normal · unmirrored')}</b></div>
          {#if error}<div class="alert red"><CircleAlert />{message(error)}</div>{/if}
          {#each warnings as warning}<div class="alert">
              <CircleAlert /><span>{t(warning)}</span>{#if warning === inferred}<button
                  class="outline"
                  on:click={confirmSize}
                >
                  {t('Confirm size')}
                </button>{/if}
            </div>{/each}
          {#if !exact}<p>{t('This preview is reduced. Fine dots may be hidden.')}</p>{/if}
          <button class="outline wide" on:click={actual} disabled={!controls}>
            <Scan />{t('Inspect at full resolution')}
          </button>
        </section>
        <section>
          <h2><Layers />{t('Before printing')}</h2>
          <p>{t('This PNG uses sRGB. Check color conversion and white ink settings.')}</p>
          <p>{t('Confirm the result with a test print.')}</p>
        </section>
      {/if}
    </div>
    <button class="output" on:click={review} disabled={!controls}>
      <span class="fileicon"><Picture /></span>
      <span>
        <strong>{t('Transparent PNG')}</strong><small>
          sRGB · {settings.ppi} ppi · {t('Individual design')}
        </small>
      </span><ChevronRight />
    </button>
  </aside>
</main>
{#if dragFiles}<div class="drop"><Upload />{t('Drop a PNG, SVG or project')}</div>{/if}
{#if notice || problem}<div class="toast" role="status">
    {notice ? t(notice) : message(problem)}{#if notice}<button
        class="icon"
        aria-label={t('Dismiss')}
        on:click={() => (notice = '')}
      >
        <X />
      </button>{:else if problem === 'stored'}<button
        class="outline"
        on:click={() => {
          modalKind = 'recover'
          modal.showModal()
        }}
      >
        {t('Recover')}
      </button>{/if}
  </div>{/if}
{#if fitting && doc}
  {#key doc.snapshots[doc.cursor]}
  <GarmentStudio {doc} {lang} {normalized} live={trusted} bind:editing={fittingEdit}
    bind:liveCanvas={mockup} bind:shareImage={sharingGarment} locked={exporting || !!problem} title={activeLabel || stem(doc.source.name)}
    choices={garmentChoices} read={readDesign} close={closeFitting} apply={applyPlacement} />
  {/key}
{/if}
{#if variantBase}
  <Variants {lang} background={bg} {custom} current={variantBase} {siblings}
    read={readDesign} create={createVariant} choose={chooseVariant} close={closeVariants} />
{/if}
{#if designs.length}
  <Workspace bind:access bind:this={workspace} bind:items={designs} bind:project={folder} active={activeId}
    {lang} {language} {hosted} loading={loading||catalogBusy} bind:projects={projectNames} {modify} {requestImage} {refresh} {recipes} status={status || (sampleActive ? 'Sample' : 'Local file')}
    warning={problem ? message(problem) : libraryError} blocked={!!problem}
    close={returnToCanvas} choose={chooseDesign} save={downloadDesign}
    apply={recipe => {
      try {
        applyRecipe(recipe)
        workspace.hide()
      } catch (e) {libraryError = message((e as Error).message)}
    }}
    pick={() => file.click()}
  />
{/if}
<dialog bind:this={modal} on:cancel={cancelExport} on:close={() => {
  if (!modal.open) pending = undefined
}}>
  {#if modalKind === 'replace'}
    <h3>{t('Replace current artwork?')}</h3>
    <p>{t(hosted && !problem ? 'The current design will stay in Workspace.' : 'Save a project copy to keep your current artwork and settings.')}</p>
    <div class="actions">
      <button on:click={() => modal.close()}>{t('Cancel')}</button><button
        class="outline"
        on:click={save}
      >
        {t('Save project')}
      </button>
      <button
        class="primary"
        on:click={() => {
          if (pending) void confirmImport(pending)
          pending = undefined
          modal.close()
        }}
      >
        {t('Replace')}
      </button>
    </div>
  {:else if modalKind === 'recover'}
    <h3>{t('Recover the saved project')}</h3>
    <p>{t('The saved file is damaged or needs a newer version. Download it before starting again.')}</p>
    <p>{t('Check that the download finished. Starting again can replace the file immediately.')}</p>
    <div class="actions">
      <button on:click={() => modal.close()}>{t('Cancel')}</button>
      <button class="outline" on:click={rescue}>{t('Download file')}</button>
      <button class="primary" disabled={!rescued} on:click={discard}>{t('Start again')}</button>
    </div>
  {:else}
    <h3>{t('Export review')}</h3>
    <strong>{activeLabel || doc?.source.name}</strong>
    <div class="summary">
      <div class="row">{t('Print size')}<b>{settings.width} × {+mmH.toFixed(3)} mm</b></div>
      <div class="row">{t('Output')}<b>{result?.tw} × {result?.th} px · {settings.ppi} ppi</b></div>
      <div class="row">{t('Color')}<b>PNG · sRGB · RGBA8</b></div>
      <div class="row">{t('Orientation')}<b>{t('Normal · unmirrored')}</b></div>
      <div class="row">
        {t('Halftone')}<b>
          {settings.screen
            ? shapeName(settings.shape) +
              (stochastic ? ` · ${all.dot} mm` : ` · ${settings.lpi} LPI · ${settings.angle}°`) +
              (all.wear ? ` · ${t('Wear')} ${all.wear}%` : '')
            : t('Off')}
        </b>
      </div>
    </div>
    {#each warnings as warning}<div class="alert">
        <CircleAlert /><span>{t(warning)}</span>{#if warning === inferred}<button
            class="outline"
            disabled={exporting}
            on:click={confirmSize}
          >
            {t('Confirm size')}
          </button>{/if}
      </div>{/each}
    <p>{t('This PNG uses sRGB. Check color conversion and white ink settings.')}</p>
    <p>{t('Check the final size in your print software.')}</p>
    <div class="actions">
      <button
        on:click={() => {
          cancelExport()
          modal.close()
        }}
      >
        {t('Cancel')}
      </button>
      <button
        class="primary"
        disabled={exporting || !controls || (exact && result?.visible === 0)}
        on:click={exportPNG}
      >
        {#if exporting}<LoaderCircle class="spin" />{t('Processing…')}{:else}<Download />{t(
            'Download PNG',
          )}{/if}
      </button>
    </div>
  {/if}
</dialog>
