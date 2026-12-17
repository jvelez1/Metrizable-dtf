<script lang="ts">
  import { X, KeyRound } from '@lucide/svelte'
  import { projectAccess, type ProjectAccess } from './service'
  import { MAX_INPUT } from './model'
  import { load, pack, isProject } from './files'
  import { translate } from './strings'

  export let access: ProjectAccess | undefined
  export let project: string
  export let lang: string
  export let busy: boolean
  let dialog: HTMLDialogElement
  let edit = false
  let variants = false
  let file: File | undefined
  let waiting = false
  let error = ''
  let picker: HTMLInputElement
  $: t = (text: string) => translate(lang, text)

  function open() {
    file = undefined
    edit = false
    variants = false
    error = ''
    dialog.showModal()
  }
  async function submit(revoke: boolean) {
    if (waiting) return
    waiting = true
    error = ''
    try {
      if (revoke) access = await projectAccess('revoke')
      else {
        const parts: BlobPart[] = [edit && variants ? 'variants\n' : edit ? 'edit\n' : 'read\n', project, '\n']
        if (edit && file) {
          error = 'Choose a supported PNG or SVG with a print size.'
          if (file.size > MAX_INPUT) throw Error()
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (isProject(bytes)) throw Error()
          const doc = await load(file.name, bytes)
          if (!file.name.toLowerCase().endsWith('.' + doc.source.type) || doc.source.notes.includes('scale'))
            throw Error()
          if (doc.source.type === 'png') {
            const image = await createImageBitmap(file)
            image.close()
          }
          parts.push(await pack(doc))
          error = ''
        }
        access = await projectAccess('grant', new Blob(parts))
      }
      file = undefined
      dialog.close()
    } catch {
      error ||= 'Could not confirm project access. Check the connection and try again.'
    } finally {
      waiting = false
    }
  }
</script>

{#if project || access?.project}
  <button class="outline" class:shared={access?.project} on:click={open}>
    <KeyRound />{t(access?.project ? 'Project access active' : 'Project MCP')}
  </button>
{/if}
<dialog
  bind:this={dialog}
  aria-label={t('Project MCP')}
  on:cancel={(e) => {
    if (waiting) e.preventDefault()
  }}
>
  <div class="row">
    <h2>{t('Project MCP')}</h2>
    <button class="icon" disabled={waiting} aria-label={t('Close')} on:click={() => dialog.close()}>
      <X />
    </button>
  </div>
  {#if access?.project}
    <strong>{access.project}</strong>
    <p>
      {t(access.edit ? 'Automatic edits' : 'Read only')} · {access.minutes} min
      {#if access.variants} · {t('Variant creation enabled')}{/if}
      {#if access.staged}
        · {t('One import ready')}{/if}
    </p>
    <button disabled={waiting} class="outline" on:click={() => submit(true)}>
      {t('Revoke project access')}
    </button>
  {:else if project}
    <strong>{project}</strong>
    <p>
      {t(
        'All connected project clients can read design names and settings for one hour, even after you close this tab. External AI clients may send this data to their provider.',
      )}
    </p>
    <p>{t('Includes designs added later. No images, exports or deletion through these tools.')}</p>
    <label>
      <input type="checkbox" disabled={waiting} bind:checked={edit} on:change={() => { file = undefined; variants = false }} />{t(
        'Allow automatic edits, undo and redo',
      )}
    </label>
    {#if edit}
      <label>
        <input type="checkbox" disabled={waiting} bind:checked={variants} />{t('Allow creating variants')}
      </label>
      <label class="file">
        {t('Optional one-time import')}
        <input
          bind:this={picker}
          disabled={waiting}
          type="file"
          accept=".png,.svg"
          on:change={() => (file = picker.files?.[0])}
        />
      </label>
    {/if}
    <button class="primary" disabled={busy || waiting} on:click={() => submit(false)}>
      {t(edit ? 'Allow edits for 1 hour' : 'Share read only for 1 hour')}
    </button>
  {/if}
  {#if error && !waiting}<p role="alert">{t(error)}</p>{/if}
</dialog>

<style>
  dialog {
    width: min(410px, 92vw);
    padding: 24px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }
  strong,
  label,
  .primary {
    display: block;
    margin-top: 16px;
  }
  .row {
    justify-content: space-between;
  }
  input {
    vertical-align: middle;
    margin-right: 8px;
  }
  .file input {
    display: block;
    margin-top: 6px;
    max-width: 100%;
  }
  .shared {
    color: #81dabb;
  }
  p[role='alert'] {
    color: #ffbf91;
  }
</style>
