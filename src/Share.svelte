<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { DocumentState } from './model'
  import { currentRevision, liveAvailable } from './service'
  import Live from './Live.svelte'
  import Review from './Review.svelte'
  import { PlugZap } from '@lucide/svelte'
  import { translate } from './strings'
  import { checks, messages, exchange, nonce, snapshot, thumbnail, type Shared } from './share'
  const preference = 'romy-live-paused'
  export let trusted=false
  let live = false
  try { live = liveAvailable && localStorage.getItem(preference) !== '1' } catch {}
  $: trusted=live
  function chooseLive(on: boolean) {
    try { localStorage.setItem(preference, on ? '0' : '1') } catch {}
    live = on
    if (panel?.open) panel.close()
  }
  export let revert: (delta: number) => void
  export let canvas: HTMLCanvasElement
  export let commit: (doc: DocumentState, key: string, id: string, revision: string) => Promise<void>
  export let generate: (signal: AbortSignal, area?:number) => Promise<{ file: Blob; download: () => void }>
  let controller: AbortController | undefined
  let working = false
  let exportError = false
  async function approvePNG() {
    if (
      !panel.open ||
      working ||
      state.pending ||
      state.busy ||
      blocked ||
      !key ||
      state.seq !== baseSeq ||
      !proposal.includes(' export requested ')
    )
      return
    const id = proposal.split(' ')[0],
      session = key,
      job = new AbortController()
    working = true
    exportError = false
    clearTimeout(timer)
    let pulse: ReturnType<typeof setInterval> | undefined
    try {
      await exchange(session, 'export_begin', id)
      if (session !== key || state.seq !== baseSeq || state.busy) throw Error('stale')
      controller = job
      pulse = setInterval(() => {
        void exchange(session, 'export_tick', id).catch(() => job.abort())
      }, 4000)
      const downloadPNG = await generate(job.signal)
      clearInterval(pulse)
      controller = undefined
      if (job.signal.aborted || session !== key || state.seq !== baseSeq) throw Error('stale')
      await exchange(session, 'export_generated', id)
      if (session === key) downloadPNG.download()
      panel.close()
    } catch {
      exportError = !job.signal.aborted
      await exchange(session, job.signal.aborted ? 'export_cancelled' : 'export_failed', id).catch(() => {})
    } finally {
      clearInterval(pulse)
      controller = undefined
      working = false
      proposal = ''
      if (session === key) timer = setTimeout(() => step('sync'), 100)
    }
  }
  async function apply(doc: DocumentState, reviewed: string) {
    if (
      working ||
      state.busy ||
      blocked ||
      !key ||
      reviewed !== proposal ||
      state.pending ||
      baseSeq !== state.seq ||
      !panel.open
    )
      return
    working = true
    clearTimeout(timer)
    try {
      await commit(doc, key, proposal.split(' ')[0], currentRevision())
      proposal = ''
      panel.close()
      if (key) timer = setTimeout(() => step('sync'), 100)
    } catch {
      stop('conflict')
    } finally {
      working = false
    }
  }
  let imageStatus = ''
  let proposal = '',
    baseSeq = 0
  $: if (proposal && (baseSeq !== state.seq || state.pending)) proposal = ''
  async function decline() {
    const id = proposal.split(' ')[0]
    proposal = ''
    try {
      await exchange(key, 'decline', id)
    } catch {
      stop('stale')
    }
  }
  async function shareImage() {
    const session = key
    try {
      imageStatus = 'sending'
      const version = snapshot(state)
      await exchange(session, 'sync', version)
      if (session !== key || version !== snapshot(state) || state.busy) throw Error('stale')
      await exchange(session, 'image', version + '\n' + thumbnail(canvas))
      if (key === session) imageStatus = 'sent'
    } catch {
      if (key === session) imageStatus = 'failed'
    }
  }
  export let state: Shared
  export let lang: string
  export let blocked: boolean
  let panel: HTMLDialogElement
  let key = '',
    code = '',
    problem = '',
    active = false,
    waiting = false,
    owner = state.doc.source
  let timer: ReturnType<typeof setTimeout>
  let until = 0
  $: tr = (en: string, es: string) => (lang === 'es' ? es : en)
  $: if (key && (owner !== state.doc.source || blocked)) stop('conflict')
  function stop(reason = '') {
    controller?.abort()
    const old = key
    clearTimeout(timer)
    key = code = proposal = imageStatus = ''
    waiting = active = false
    problem = reason
    if (old) void exchange(old, 'stop').catch(() => {})
  }
  onDestroy(() => stop())
  async function step(op: string) {
    if (waiting || working) return
    if (op === 'open') {
      problem = ''
      owner = state.doc.source
      key = nonce()
    }
    const session = key
    if (!session) return
    clearTimeout(timer)
    waiting = true
    const revision = currentRevision()
    try {
      const seq = state.seq
      const body = op === 'grant' ? code + ' ' + snapshot(state) : op === 'sync' ? snapshot(state) : ''
      const reply = await exchange(session, op, body)
      if (working) return
      if (session !== key) {
        if (op === 'open') void exchange(session, 'stop').catch(() => {})
        return
      }
      if (op === 'sync' && reply !== 'active' && seq === state.seq && !state.pending && !state.busy) {
        baseSeq = seq
        proposal = reply
      } else if (reply === 'active') {
        proposal = ''
        if (!active) {
          until = Date.now() + 900000
          active = true
          panel.close()
        }
      } else if (op === 'poll' && reply !== 'waiting') code = reply
      timer = setTimeout(() => step(active ? 'sync' : 'poll'), 1000)
    } catch (e) {
      if (
        session === key &&
        op === 'sync' &&
        !working &&
        (e as Error).message === 'conflict' &&
        (state.pending || revision !== currentRevision())
      )
        timer = setTimeout(() => step('sync'), 350)
      else if (session === key && !working) stop((e as Error).message)
    } finally {
      if (session === key) waiting = false
    }
  }
</script>

<svelte:window on:pagehide={() => stop()} on:storage={(e) => {
  if (e.key === preference && e.newValue === '1') live = false
}} />
{#if live}
  <Live {canvas} {revert} {commit} {generate} {state} {lang} {blocked} pause={() => chooseLive(false)} />
{:else}
<button
  class="outline mcp"
  class:live={active}
  class:lost={problem}
  on:click={() => panel.showModal()}
  title={tr('Share this tab', 'Compartir esta pestaña')}
>
  <PlugZap /> MCP{proposal ? ' · 1' : active ? ' · ON' : problem ? ' !' : ''}
</button>
<dialog
  class:reviewing={!!proposal}
  on:cancel={(e) => {
    if (working) e.preventDefault()
  }}
  bind:this={panel}
  aria-labelledby="share-heading"
  on:close={() => {
    if (!active) stop()
  }}
>
  {#if proposal.includes(' export ')}
    <h3 id="share-heading">{tr('Review PNG download', 'Revisar descarga del PNG')} · MCP</h3>
    {@const s = state.doc.snapshots[state.doc.cursor]}
    <strong>{s.width} mm · {s.ppi} ppi · {state.result?.tw} × {state.result?.th} px</strong>
    <p>
      {tr(
        'The PNG stays in your browser downloads. Your AI client receives only the status.',
        'El PNG se descarga desde el navegador. El cliente de IA solo recibe el estado.',
      )}
    </p>
    {#each checks(state.doc, s, state.result) as i}
      <p>{translate(lang, messages[i])}</p>
    {/each}
    <div class="actions">
      {#if controller}
        <button class="outline" on:click={() => controller?.abort()}>
          {tr('Cancel export', 'Cancelar exportación')}
        </button>
      {:else}
        <button disabled={working} on:click={decline}>{tr('Decline', 'Rechazar')}</button>
        <button
          class="primary"
          disabled={working || state.busy || !!state.error || !state.result || state.pending}
          on:click={approvePNG}
        >
          {tr('Download PNG', 'Descargar PNG')}
        </button>
      {/if}
    </div>
  {:else if proposal}
    <h3 id="share-heading">
      {proposal.includes(' undo ')
        ? tr('Review undo', 'Revisar deshacer')
        : proposal.includes(' redo ')
          ? tr('Review redo', 'Revisar rehacer')
          : tr('Review proposal', 'Revisar propuesta')} · MCP
    </h3>
    {#key proposal}
      <Review doc={state.doc} {proposal} {lang} original={canvas} {decline} {working} {apply} />
    {/key}
  {:else}
    <h3 id="share-heading">{tr('Share this tab', 'Compartir esta pestaña')} · MCP</h3>
    <p>
      {tr(
        'The paired client can read measurements, settings and print checks for 15 minutes. It may send them to its AI provider.',
        'El cliente vinculado podrá leer medidas, ajustes y verificaciones durante 15 minutos. Podría enviarlos a su proveedor de IA.',
      )}
    </p>
    <p>
      {tr(
        'No file names, originals or history. Opening another design ends the session.',
        'Se excluyen los nombres, el original y el historial. Abrir otro diseño cierra la sesión.',
      )}
    </p>
    {#if exportError}<p role="alert">
        {tr(
          'Export failed. Check the revision and print settings.',
          'Falló la exportación. Revisa la versión y los ajustes de impresión.',
        )}
      </p>{/if}
    <div class="summary" role="status">
      {#if active}
        <strong>
          {tr('Connected until', 'Conectado hasta')}
          {new Date(until).toLocaleTimeString()} · {code}
        </strong>
        <p>
          {tr(
            'The client may send this processed thumbnail to its provider. One retrieval within 60 seconds.',
            'El cliente podría enviar esta miniatura procesada a su proveedor. Una sola consulta en 60 segundos.',
          )}
        </p>
        <button
          class="outline"
          disabled={state.busy ||
            !!state.error ||
            !state.result ||
            state.pending ||
            imageStatus === 'sending'}
          on:click={shareImage}
        >
          {tr('Share thumbnail once', 'Compartir miniatura una vez')}
        </button>
        {#if imageStatus === 'sent'}{tr(
            'Sent for one retrieval. Ask for preview_render.',
            'Enviada para una consulta. Pide preview_render.',
          )}
        {:else if imageStatus === 'failed'}{tr(
            'Check the current revision and try again.',
            'Revisa la versión actual y vuelve a intentarlo.',
          )}{/if}
      {:else if problem || blocked}
        {problem === 'in_use'
          ? tr('Another tab or client is pairing. Stop it first.', 'Hay otra conexión. Ciérrala primero.')
          : tr(
              'Sharing stopped. Check the connection and saved revision.',
              'Conexión detenida. Revisa la conexión y la versión guardada.',
            )}
      {:else if code}
        {tr(
          'Compare this code with your client. Only approve a match.',
          'Compara el código con el de tu cliente. Acepta solo si coincide.',
        )}
        <strong class="code">{code}</strong>
      {:else if key}
        {tr(
          'Ask your client to run session_pair within two minutes.',
          'Pide a tu cliente que ejecute session_pair en los próximos dos minutos.',
        )}
      {:else}
        {tr(
          'Start here, then run session_pair from the client you trust.',
          'Empieza aquí y ejecuta session_pair desde tu cliente de confianza.',
        )}
      {/if}
    </div>
  {/if}
  <div class="actions">
    <button disabled={working} on:click={() => panel.close()}>
      {active ? tr('Close', 'Cerrar') : tr('Cancel', 'Cancelar')}
    </button>
    {#if active}
      <button
        class="outline"
        disabled={working}
        on:click={() => {
          stop()
          panel.close()
        }}
      >
        {tr('Stop sharing', 'Dejar de compartir')}
      </button>
    {:else if !key}
      {#if liveAvailable}
        <button disabled={blocked || waiting} on:click={() => chooseLive(true)}>
          {tr('Resume Live', 'Reanudar Live')}
        </button>
      {/if}
      <button class="primary" disabled={blocked || waiting} on:click={() => step('open')}>
        {tr('Start pairing', 'Iniciar vinculación')}
      </button>
    {:else if code}
      <button class="primary" disabled={waiting || blocked} on:click={() => step('grant')}>
        {tr('Share measurements', 'Compartir medidas')}
      </button>
    {/if}
  </div>
</dialog>
{/if}

<style>
  dialog.reviewing {
    width: 600px;
    max-width: 94vw;
    max-height: 92dvh;
  }
  .mcp.live,
  .code {
    color: var(--accent);
    border-color: var(--accent);
  }
  .code {
    font: 600 24px monospace;
    letter-spacing: 0.14em;
  }
  .mcp.lost {
    color: #ffd69c;
  }
  dialog {
    width: 420px;
    line-height: 1.55;
  }
  @media (max-width: 760px) {
    .mcp {
      padding: 0 4px;
      gap: 3px;
      font-size: 11px;
    }
  }
</style>
