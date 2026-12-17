<script lang="ts">
  import { onMount } from 'svelte'
  import { checkGarmentOutput, currentRevision, reconnectLive } from './service'
  import { exchange, nonce, liveSnapshot as snapshot, thumbnail, type Shared } from './share'
  import { decodeGarment,editGarment,garmentActions } from './garmentCommands'
  import { candidate, differences } from './proposal'
  import type { DocumentState, Settings } from './model'
  import { layersOf, finishName, goldStyles } from './studio'
  import { translate } from './strings'
  import { PlugZap } from '@lucide/svelte'

  export let state: Shared
  export let lang: string
  export let blocked: boolean
  export let canvas: HTMLCanvasElement
  export let commit: (doc: DocumentState, key: string, id: string, revision: string) => Promise<void>
  export let generate: (signal: AbortSignal, area?:number) => Promise<{ file: Blob; download: () => void }>
  export let pause: () => void
  export let revert: (delta: number) => void

  let panel: HTMLDialogElement
  let key = ''
  let attached = false
  let running = false
  let status = ''
  let error = ''
  let timer: ReturnType<typeof setTimeout>
  let job: AbortController | undefined
  let images = false
  let lastImage = ''
  let imageTime = 0
  let lastMockup=''
  let mockupTime=0
  $: if(!state.mockup && lastMockup && key) {
    lastMockup=''
    void exchange(key,'garment_hide').catch(()=>disconnect())
  }
  let alive = false
  let hidden = false
  let stopped = false
  let pendingReview = ''
  let competingSince = 0
  // Identity, not a cursor offset. The rolling history can evict or branch away from the anchor.
  const sessionSteps = new WeakSet<DocumentState['snapshots'][number]>()
  function describe(before: Settings, after: Settings, locale: string) {
    const changes = differences(before, after).map(([field,,v]) => field + ' → ' + v)
    if(JSON.stringify(before.garment)!==JSON.stringify(after.garment))changes.push(translate(locale,'Garment Studio'))
    const previous = layersOf(before.studio)
    layersOf(after.studio).forEach((layer, i) => {
      if (JSON.stringify(previous[i]) === JSON.stringify(layer)) return
      const name = layer.finish === 'gold' && layer.lighting
        ? goldStyles[layer.lighting.alloy] : finishName[layer.finish]
      const names = [name, ...(layer.mix ?? []).map(part => finishName[part.finish])]
      changes.push((locale === 'es' ? 'Capa ' : 'Layer ') + (i + 1) + ' → ' + names.map(n=>translate(locale,n)).join(' + '))
    })
    return changes.join(', ')
  }
  function undoCount(doc: DocumentState) {
    let i = doc.cursor
    while (i > 0 && sessionSteps.has(doc.snapshots[i])) i--
    return doc.cursor - i
  }
  $: count = undoCount(state.doc)
  function revertEdits() {
    if (!count || blocked || state.pending || state.busy || running) return
    revert(-count)
    panel.close()
  }
  $: tr = (en: string, es: string) => lang === 'es' ? es : en
  $: steps = (state.doc.aiSteps ?? []).slice().reverse()
  $: if (blocked && key) disconnect()
  $: if (alive && !hidden && !blocked && !key && !stopped) void sync()

  function disconnect() {
    clearTimeout(timer)
    const previous = key
    key = ''
    attached = false
    job?.abort()
    lastImage = ''
    lastMockup = ''
    pendingReview = ''
    if (previous) void exchange(previous, 'stop').catch(() => {})
  }
  function stop() {
    stopped = true
    disconnect()
    pause()
  }
  onMount(() => {
    alive = true
    return () => {
      alive = false
      disconnect()
    }
  })
  function setImages(on: boolean) {
    images = on
    lastImage = ''
    if (!on) void exchange(key, 'hide').catch(() => disconnect())
  }
  function manualEdit() {
    return !!state.garmentBusy || !!document.querySelector('dialog[open]:not([data-garment]),dialog[data-garment] input:not([type=checkbox]):focus,dialog[data-garment] select:focus,input[type=text]:focus, input[type=range]:active')
  }
  function ready() {
    return !blocked && !state.pending && !state.busy && !manualEdit()
  }
  async function publish(session: string, id: string, seq: number,area?:number) {
    const controller = new AbortController()
    job = controller
    let pulse: ReturnType<typeof setInterval> | undefined
    try {
      await exchange(session, 'export_begin', id)
      if (key !== session || seq !== state.seq || !ready()) throw Error('stale')
      pulse = setInterval(() => {
        void exchange(session, 'export_tick', id).catch(() => controller.abort())
      }, 4000)
      const { file } = await generate(controller.signal,area)
      if (controller.signal.aborted || session !== key || state.seq !== seq || blocked) throw Error('stale')
      status = await exchange(session, 'publish', new Blob([id, file]))
    } catch {
      const cancelled = controller.signal.aborted
      await exchange(session, cancelled ? 'export_cancelled' : 'export_failed', id).catch(() => {})
      error = cancelled ? tr('Cancelled', 'Cancelado') : tr('Export failed', 'Falló la exportación')
    } finally {
      clearInterval(pulse)
      job = undefined
    }
  }

  // At most one sync or commit in flight. A browser edit always takes precedence
  // over a response that was calculated against an older snapshot.
  async function sync() {
    if (!alive || stopped || hidden) return
    if (blocked) return
    if (!key) key = nonce()
    const session = key
    const revision = currentRevision()
    const seq = state.seq
    let delay = 250
    try {
      if (!attached && !ready()) return
      const version = snapshot(state, revision)
      const reply = await exchange(session, attached ? 'sync' : 'live', version)
      if (session !== key) {
        void exchange(session, 'stop').catch(() => {})
        return
      }
      attached = true
      competingSince = 0
      if (revision !== currentRevision() || seq !== state.seq || !ready()) return
      const [id, action, phase,...values] = reply.split(' ')
      pendingReview = phase === 'review' ? id : ''
      if (phase === 'requested') {
        running = true
        error = status = ''
        if (action === 'export' || action==='garment_export') await publish(session, id, seq,action==='garment_export'?Number(values[0]):undefined)
        else {
          let next: DocumentState
          try {
            if(garmentActions.some(a=>a===action)){
              next=await editGarment(state.doc,action,decodeGarment(action,values))
              await checkGarmentOutput(next)
              if(key!==session || !ready() || seq!==state.seq || revision!==currentRevision())return
            } else next = candidate(state.doc, reply)
          } catch {
            // Validate the entire stack before saving. An incompatible layer must not pause Live.
            await exchange(session, 'decline', id)
            delay = 0
            return
          }
          if (action === 'edit'||action.startsWith('garment_')) sessionSteps.add(next.snapshots[next.cursor])
          await commit(next, session, id, revision)
        }
        delay = 0
      } else if (state.mockup && (version!==lastMockup || Date.now()-mockupTime>45000)) {
        const image=state.mockup
        try {
          await exchange(session,'garment_image',version+'\n'+thumbnail(image))
          if(image!==state.mockup || key!==session)await exchange(session,'garment_hide')
          else {lastMockup=version;mockupTime=Date.now()}
        }catch{mockupTime=Date.now();lastMockup=version}
      } else if (images && (version !== lastImage || Date.now() - imageTime > 45000) && !state.error && state.result) {
        try {
          await exchange(session, 'image', version + '\n' + thumbnail(canvas))
          if (!images) await exchange(session, 'hide')
          lastImage = version
          imageTime = Date.now()
        } catch { images = false }
      }
    } catch (e) {
      if (session !== key) return
      const reason = e instanceof Error ? e.message : ''
      // A replacement tab can race the previous tab's pagehide request.
      if (reason === 'in_use') {
        competingSince ||= Date.now()
        if (Date.now() - competingSince < 16000) {
          delay = 1000
          return
        }
      }
      if (reason === 'conflict' && (state.pending || seq !== state.seq || revision !== currentRevision())) return
      // Project can advance the catalog without changing this design. Give
      // the normal poll time to load an authorized update before pausing Live.
      if (reason === 'conflict' && attached) {
        competingSince ||= Date.now()
        if (Date.now() - competingSince < 6000) {
          delay = 500
          return
        }
      }
      if (reason === 'conflict' && !attached && await reconnectLive(revision, () =>
        alive && key === session && seq === state.seq && ready()).catch(() => false)) return
      if (reason === 'not_shared' || reason === 'unavailable' || e instanceof TypeError || (e instanceof Error && e.name === 'TimeoutError')) {
        attached = false
        lastMockup=''
        lastImage = ''
        delay = 1000
      } else {
        error = reason === 'in_use'
          ? tr('Another tab owns MCP', 'Otra pestaña controla MCP')
          : tr('Live paused. Check the launcher and saved version.', 'Live en pausa. Revisa el inicio y la versión guardada.')
        stopped = true
        disconnect()
      }
    } finally {
      running = false
      if (alive && !hidden && !stopped && session === key) timer = setTimeout(sync, delay)
    }
  }
  function hidePage() {
    hidden = true
    disconnect()
  }
  function retry() {
    stopped = false
    competingSince = 0
    error = ''
    panel.close()
  }
  async function decline() {
    await exchange(key, 'decline', pendingReview).catch(() => {})
    pendingReview = ''
  }
</script>

<svelte:window on:pagehide={hidePage} on:pageshow={() => hidden = false} />
<button class="outline" class:live={attached} on:click={() => panel.showModal()}>
  <PlugZap />{error || blocked ? 'MCP !' : running ? (job ? 'PNG…' : 'AI…') : pendingReview ? 'MCP · 1' : attached ? 'MCP · Live' : 'MCP…'}
</button>
<dialog bind:this={panel} aria-labelledby="live-heading">
  <h3 id="live-heading">MCP · Live</h3>
  <p>{tr('The trusted launcher can edit this design and save new PNGs to ~/RomyDTF-Exports. Your client may send shared information to its provider.', 'El conector autorizado puede editar este diseño y guardar PNG nuevos en ~/RomyDTF-Exports. Tu cliente puede enviar los datos compartidos a su proveedor.')}</p>
  <div role="status">{error || status}</div>
  {#if attached}
    <label>
      <input type="checkbox" checked={images} on:change={(event) => setImages(event.currentTarget.checked)}/>
      {tr('Share processed thumbnails for this design', 'Compartir miniaturas procesadas de este diseño')}
    </label>
    {#if pendingReview}
      <p>{tr('A proposal is waiting. Ask for commands_apply to use it.', 'Hay una propuesta pendiente. Pide commands_apply para usarla.')}</p>
      <button on:click={decline}>{tr('Decline', 'Rechazar')}</button>
    {/if}
  {/if}
  {#if steps.length}
    <h3>{tr('AI edits', 'Cambios de IA')}</h3>
    {#if count}
      <button class="outline" disabled={blocked || state.pending || state.busy || running} on:click={revertEdits}>
        {tr('Undo AI edits', 'Deshacer cambios de IA')} ({count})
      </button>
    {/if}
    <ol>
      {#each steps as i}
        <li class:muted={i > state.doc.cursor}>
          #{i+1} · {state.doc.snapshots[i].width} mm · {state.doc.snapshots[i].ppi} ppi
          {#if i > 0}
            <small>{describe(state.doc.snapshots[i-1], state.doc.snapshots[i], lang)}</small>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
  <div class="actions">
    <button class="outline" on:click={stop} disabled={running && !job}>{tr('Pause Live', 'Pausar Live')}</button>
    {#if stopped && !blocked}<button on:click={retry}>{tr('Reconnect', 'Reconectar')}</button>{/if}
    {#if job}<button on:click={() => job?.abort()}>{tr('Cancel export', 'Cancelar exportación')}</button>{/if}
    <button class="primary" on:click={() => panel.close()}>{tr('Close', 'Cerrar')}</button>
  </div>
</dialog>

<style>
  .live { color: var(--accent); border-color: var(--accent) }
  dialog { width: 460px; max-width: 94vw; line-height: 1.55 }
  ol { max-height: 28vh; overflow: auto; padding: 0; list-style: none }
  small { display: block; overflow-wrap: anywhere }
  li { padding: .35rem 0 }
  .muted { opacity: .65 }
  label { display: flex; align-items: center; gap: .5rem; margin: 1rem 0 }
  [role=status] { overflow-wrap: anywhere; color: var(--accent) }
</style>
