<script lang="ts">
  import { tick } from 'svelte'
  import {
    House,
    LayoutGrid,
    Folder,
    FolderOpen,
    FolderPlus,
    BookMarked,
    Image as Picture,
    ArrowLeft,
    ArrowUpRight,
    Search,
    X,
    Upload,
    HardDrive,
    Download,
    Plus,
    ChevronRight,
    CircleAlert,
    LoaderCircle,
    List,
    Check,
    Globe,
    Star,
    Trash2,
    Ellipsis,
    Undo2,
    Pencil,
    Copy,
  } from '@lucide/svelte'
  import ProjectAccessPanel from './ProjectAccess.svelte'
  import type { Command, ProjectAccess } from './service'
  import { builtin, type Recipe } from './recipes'
  import { matches, uniqueProject, filename, titleOf, dimensions, distinct, type Design } from './workspace'
  import { translate } from './strings'

  export let items: Design[]
  export let active: number
  export let lang: string
  export let language: () => void
  export let hosted: boolean
  export let access: ProjectAccess | undefined
  export let loading: boolean
  export let blocked: boolean
  export let status: string
  export let warning: string
  export let recipes: Recipe[]
  export let close: () => void
  export let choose: (item: Design, original: boolean) => void
  export let apply: (recipe: Recipe) => void
  export let pick: () => void
  export let save: (item: Design) => void

  let layer: HTMLDialogElement
  let scroll: HTMLDivElement
  let search: HTMLInputElement
  let newName: HTMLInputElement
  let last: HTMLElement | null = null
  let offset = 0
  export let projects: string[]
  export let modify: (op: Command, id: number, value?: string) => Promise<boolean>
  export let refresh: number
  export let requestImage: (id: number) => void
  let details: Design | undefined
  let action: 'menu' | 'rename' | 'trash' = 'menu'
  let alias = ''
  let editName: HTMLInputElement
  let popup: HTMLDialogElement
  async function actions(item: Design) {
    details = item
    action = 'menu'
    await tick()
    popup.showModal()
  }
  async function rename(item: Design) {
    alias = titleOf(item)
    action = 'rename'
    await tick()
    editName.select()
  }
  function copyName(item: Design) {
    const base = titleOf(item).slice(0, 48) + ' · ' + t('Copy')
    let value = base
    let i = 2
    while (items.some((other) => titleOf(other) === value)) value = base + ' ' + i++
    return value
  }
  async function update(op: Command, item: Design, value = '') {
    if (await modify(op, item.id, value)) popup.close()
  }
  async function move(item: Design, select: HTMLSelectElement) {
    const value = select.value
    if (!hosted) {
      item.project = value
      items = [...items]
    } else if (!(await modify('move', item.id, value))) select.value = item.project
  }
  function watch(node: HTMLElement, options: { id: number; refresh: number }) {
    if (!hosted || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect()
        requestImage(options.id)
      }
    })
    observer.observe(node)
    return {
      update(next: typeof options) {
        if (next.refresh !== options.refresh) {
          options = next
          observer.observe(node)
        }
      },
      destroy: () => observer.disconnect(),
    }
  }
  const routes = ['Home', 'Projects', 'Designs', 'Assets', 'Recipes', 'Favorites', 'Trash'] as const
  const icons = [House, Folder, LayoutGrid, Picture, BookMarked, Star, Trash2]
  type Page = (typeof routes)[number]
  let page: Page = 'Home'
  export let project = ''
  let query = ''
  let creating = false
  let name = ''
  let list = false
  let show = false
  $: t = (text: string) => translate(lang, text)
  $: current = items.find((d) => d.id === active)
  $: assets = page === 'Assets'
  $: folders = page === 'Projects' && !project
  $: home = page === 'Home' && !query.trim()
  $: live = items.filter((d) => !d.trash)
  $: sources = assets
    ? distinct(live)
    : page === 'Trash'
      ? items.filter((d) => d.trash)
      : page === 'Favorites'
        ? live.filter((d) => d.favorite)
        : live
  $: results = sources.filter(
    (d) =>
      (!project || d.project === project) && matches(titleOf(d) + ' ' + filename(d) + ' ' + d.project, query),
  )
  $: visible = home ? results.slice(0, 4) : results
  $: groups = projects.filter((p) => matches(p, query))
  $: presets = [...recipes, ...builtin].filter((r) =>
    matches(builtin.includes(r) ? t(r.name) : r.name, query),
  )
  $: title = project || t(page === 'Home' ? (home ? 'Recent designs' : 'Designs') : page)
  $: empty = page === 'Recipes' ? !presets.length : folders ? !groups.length : !visible.length
  $: busy = blocked || loading || status === 'Saving…'

  export async function open() {
    show = true
    await tick()
    layer.showModal()
    scroll.scrollTop = offset
    if (last && last.isConnected && !last.matches(':disabled')) last.focus({ preventScroll: true })
    else search.focus({ preventScroll: true })
  }

  export function hide() {
    offset = scroll.scrollTop
    last = document.activeElement instanceof HTMLElement ? document.activeElement : null
    layer.close()
    close()
  }
  function visit(next: Page, group = '') {
    page = next
    project = group
    query = ''
    creating = false
    scroll.scrollTop = 0
    search.focus({ preventScroll: true })
  }
  async function begin() {
    name = ''
    creating = true
    await tick()
    newName.focus()
  }
  async function create() {
    if (!uniqueProject(name, projects)) return
    if (hosted) {
      if (!(await modify('project', 0, name.trim()))) return
    } else projects = [...projects, name.trim()]
    visit('Projects', name.trim())
  }
  function keys(e: KeyboardEvent) {
    if (!layer.open || document.querySelectorAll('dialog[open]').length > 1) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      search.select()
    }
  }
  function cancel(e: Event) {
    e.preventDefault()
    if (creating) {
      creating = false
      search.focus()
    } else if (query) {
      query = ''
      search.focus()
    } else if (!loading) hide()
  }
</script>

<svelte:window on:keydown={keys} />
<dialog class="desk" bind:this={layer} aria-label={t('Workspace')} on:cancel={cancel}>
  {#if show}
    <div class="shell">
      <div class="rail">
        <div class="logo">
          <svg width="28" height="27" viewBox="0 0 32 30" aria-hidden="true">
            <path fill="currentColor" d="M1 26 7 4h6L7 26zm9 0L16 4h6l-6 22zm9 0 6-22h6l-6 22z" />
          </svg>RomyDTF
        </div>
        <div role="navigation" aria-label={t('Workspace')} class="links">
          {#each routes.slice(0, hosted ? routes.length : 5) as route, i}
            <button
              aria-current={page === route ? 'page' : undefined}
              disabled={loading}
              on:click={() => visit(route)}
            >
              <svelte:component this={icons[i]} />{t(route)}
            </button>
          {/each}
        </div>
        <div class="shortcuts">
          <div class="caption">
            {t('Projects')}<button
              class="icon"
              aria-label={t('New project')}
              disabled={loading}
              on:click={() => {
                visit('Projects')
                begin()
              }}
            >
              <Plus />
            </button>
          </div>
          {#each projects as p}
            <button disabled={loading} class:chosen={project === p} on:click={() => visit('Projects', p)}>
              <Folder /><span>{p}</span><small>{live.filter((d) => d.project === p).length}</small>
            </button>
          {/each}
        </div>
        <div class="privacy"><HardDrive />{t('On this device')}</div>
      </div>
      <div class="body">
        <div class="top">
          <button class="resume" disabled={loading} on:click={hide}>
            <ArrowLeft />{t('Back to editor')}
          </button>
          <div class="find">
            <Search />
            <input
              type="search"
              bind:this={search}
              bind:value={query}
              aria-label={t('Search')}
              placeholder={t('Search') + ' · ' + title}
            />
            {#if query}<button
                aria-label={t('Clear search')}
                class="icon"
                on:click={() => {
                  query = ''
                  search.focus()
                }}
              >
                <X />
              </button>{/if}
          </div>
          <button on:click={language} aria-label={t('Language')}><Globe />{lang.toUpperCase()}</button>
          <button class="primary" on:click={pick} disabled={busy}><Upload />{t('Import file')}</button>
        </div>
        <div class="scroller" bind:this={scroll}>
          <div class="inner">
            <div class="head">
              <div>
                {#if project}<button class="crumb" on:click={() => visit('Projects')} disabled={loading}>
                    <ArrowLeft />{t('Projects')}
                  </button>{/if}
                <h1>{title}</h1>
              </div>
              {#if hosted}
                <ProjectAccessPanel bind:access {project} {lang} {busy} />
              {/if}
              {#if folders}
                <button class="outline" on:click={begin} disabled={loading}>
                  <FolderPlus />{t('Create project')}
                </button>
              {:else if page !== 'Recipes'}
                {#if home && results.length > visible.length}
                  <button class="all" disabled={loading} on:click={() => visit('Designs')}>
                    {t('All designs')}<ChevronRight />
                  </button>
                {/if}
                <div class="modes">
                  <button
                    aria-label={t('Grid')}
                    title={t('Grid')}
                    aria-pressed={!list}
                    on:click={() => (list = false)}
                  >
                    <LayoutGrid />
                  </button>
                  <button
                    aria-label={t('List')}
                    title={t('List')}
                    aria-pressed={list}
                    on:click={() => (list = true)}
                  >
                    <List />
                  </button>
                </div>
              {/if}
            </div>
            {#if creating}
              <form on:submit|preventDefault={create}>
                <input
                  type="text"
                  maxlength="48"
                  aria-label={t('Project name')}
                  placeholder={t('Project name')}
                  bind:value={name}
                  bind:this={newName}
                />
                <button type="submit" class="primary" disabled={busy || !uniqueProject(name, projects)}>
                  {t('Create')}
                </button>
                <button
                  type="button"
                  on:click={() => {
                    creating = false
                    search.focus()
                  }}
                >
                  {t('Cancel')}
                </button>
                {#if name.trim() && !uniqueProject(name, projects)}<span role="alert">
                    {t('Name already used')}
                  </span>{/if}
              </form>
            {/if}
            {#if assets}<p>
                {t('Open an original as a separate design. Your edits stay with the previous version.')}
              </p>{/if}
            {#if page === 'Recipes'}
              <p>
                {t('Apply to')} <strong>{current ? titleOf(current) : ''}</strong>. {t(
                  'A recipe replaces every setting except print size and resolution. Undo brings them back.',
                )}
              </p>
            {/if}
            {#if warning}<div class="warning" role="alert"><CircleAlert />{warning}</div>{/if}
            {#if empty && !creating}
              <div class="empty">
                {#if query}
                  <Search />{t('No matches')}
                  <button
                    class="outline"
                    on:click={() => {
                      query = ''
                      search.focus()
                    }}
                  >
                    {t('Clear search')}
                  </button>
                {:else}
                  {#if page === 'Trash'}<Trash2 />{t('Trash is empty')}
                  {:else if page === 'Favorites'}<Star />{t('Star a design to find it here.')}
                  {:else}
                    <FolderOpen />{t('This project is empty')}
                    <button class="outline" disabled={busy} on:click={pick}>
                      <Upload />{t('Import into project')}
                    </button>
                    <button disabled={loading} on:click={() => visit('Designs')}>
                      {t('Organize existing designs')}
                    </button>{/if}
                {/if}
              </div>
            {:else if page === 'Recipes'}
              <div class="presets">
                {#each presets as recipe}
                  <button disabled={busy} on:click={() => apply(recipe)}>
                    <BookMarked />
                    <span>
                      <b>{builtin.includes(recipe) ? t(recipe.name) : recipe.name}</b>
                      <small>
                        {recipe.settings.screen ? (recipe.settings.lpi ?? 35) + ' LPI' : t('No halftone')}
                        {#if recipe.settings.black || recipe.settings.white || recipe.settings.custom}
                          · {t('Knockout')}{/if}
                        {#if recipe.settings.wear}
                          · {t('Wear')} {recipe.settings.wear}%{/if}
                      </small>
                    </span>
                    <ArrowUpRight />
                  </button>
                {/each}
              </div>
            {:else if !folders}
              <div class="gallery" class:list>
                {#each visible as item (item.id)}
                  {@const file = filename(item)}
                  {@const caption = titleOf(item)}
                  {@const size = dimensions(item)}
                  {@const image = assets ? item.original : item.thumbnail}
                  <div
                    class="tile"
                    use:watch={{ id: item.id, refresh }}
                    class:current={!assets && item.id === active}
                  >
                    <button
                      class="design"
                      aria-current={!assets && item.id === active ? 'true' : undefined}
                      aria-label={(assets ? t('Original') : t('Open')) + ' ' + (item.label || file)}
                      disabled={loading || !!item.trash || (busy && (item.id !== active || assets))}
                      on:click={() => choose(item, assets)}
                    >
                      <span class="art">
                        {#if image}<img src={image} alt="" draggable="false" />{:else}<Picture />{/if}
                      </span>
                      <span class="info">
                        <span class="titleline">
                          <b title={file}>{caption}</b>
                          {#if !assets && item.id === active}
                            <span class="active" title={t('In editor')}><Check />{t('In editor')}</span>
                          {:else if item.sample && item.doc?.snapshots.length === 1}
                            <span class="tag">{t('Sample')}</span>
                          {:else if !assets && !item.portable}
                            <span class="tag pending">{t('Tab only')}</span>
                          {/if}
                        </span>
                        <small>
                          {file.split('.').pop()?.toUpperCase()}{assets
                            ? ' · ' + t('Original')
                            : size
                              ? ' · ' + size
                              : ''}
                        </small>
                      </span>
                    </button>
                    {#if !assets}
                      <div class="meta">
                        {#if item.trash}
                          <button
                            aria-label={t('Restore') + ' ' + caption}
                            disabled={busy}
                            on:click={() => modify('restore', item.id)}
                          >
                            <Undo2 />{t('Restore')}
                          </button>
                        {:else}
                          <label>
                            <Folder />
                            <select
                              aria-label={t('Project for') + ' ' + (item.label || file)}
                              value={item.project}
                              disabled={busy}
                              on:change={(e) => move(item, e.currentTarget)}
                            >
                              <option value="">{t('No project')}</option>
                              {#each projects as p}<option value={p}>{p}</option>{/each}
                            </select>
                          </label>
                          {#if hosted}
                            <button
                              class="icon star"
                              title={t('Favorite')}
                              aria-label={t('Favorite') + ' ' + caption}
                              aria-pressed={!!item.favorite}
                              disabled={busy}
                              on:click={() => modify('favorite', item.id)}
                            >
                              <Star fill={item.favorite ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              class="icon"
                              title={t('Design actions')}
                              aria-label={t('Design actions') + ' ' + caption}
                              disabled={busy}
                              on:click={() => actions(item)}
                            >
                              <Ellipsis />
                            </button>
                          {/if}
                        {/if}
                        {#if !hosted}
                          <button
                            class="icon"
                            title={t('Save a portable project')}
                            aria-label={t('Save project') + ' ' + (item.label || file)}
                            on:click={() => save(item)}
                          >
                            <Download />
                          </button>{/if}
                      </div>
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
            {#if folders || home}
              {#if !folders}
                <div class="head sub">
                  <h2>{t('Projects')}</h2>
                  <button on:click={() => visit('Projects')} disabled={loading}>
                    {t('View all')}<ChevronRight />
                  </button>
                </div>
              {/if}
              <div class="groups">
                {#each groups.slice(0, folders ? groups.length : 3) as p}
                  {@const members = live.filter((d) => d.project === p)}
                  <button disabled={loading} on:click={() => visit('Projects', p)}>
                    <span class="cover" use:watch={{ id: members[0]?.id, refresh }}>
                      {#if members[0]?.thumbnail}<img src={members[0].thumbnail} alt="" />{:else}<Folder
                        />{/if}
                    </span>
                    <span>
                      <b>{p}</b><small>
                        {members.length}
                        {t(members.length === 1 ? 'design' : 'designs')}
                      </small>
                    </span><ChevronRight />
                  </button>
                {/each}
                {#if !folders}<button
                    class="add"
                    on:click={() => {
                      visit('Projects')
                      begin()
                    }}
                    disabled={loading}
                  >
                    <FolderPlus />{t('New project')}
                  </button>{/if}
              </div>
            {/if}
          </div>
        </div>
        <div class="foot">
          <span role="status">
            {#if loading}<LoaderCircle class="spin" />{t('Rendering…')}{:else}{t(status)}{/if}
          </span>
          <span>
            {t(
              hosted
                ? 'Designs and projects are saved on this device.'
                : 'This tab only. Download each design before closing.',
            )}
          </span>
        </div>
      </div>
    </div>
  {/if}
</dialog>
<dialog
  class="actionsDialog"
  aria-label={t('Design actions')}
  bind:this={popup}
  on:cancel={(e) => {
    if (loading) e.preventDefault()
  }}
  on:close={() => (details = undefined)}
>
  {#if details}
    {@const item = details}
    <div class="row">
      <h2>{titleOf(item)}</h2>
      <button class="icon" disabled={loading} aria-label={t('Close')} on:click={() => popup.close()}>
        <X />
      </button>
    </div>
    <small>{filename(item)}</small>
    {#if warning}<p role="alert">{warning}</p>{/if}
    {#if action === 'rename'}
      <form on:submit|preventDefault={() => update('rename', item, alias.trim())}>
        <input bind:this={editName} bind:value={alias} maxlength="64" aria-label={t('Design name')} />
        <button class="primary" type="submit" disabled={busy || !alias.trim()}>{t('Rename')}</button>
      </form>
    {:else if action === 'trash'}
      <p>{t('Move this design to Trash? You can restore it later.')}</p>
      <div class="row">
        <button disabled={loading} on:click={() => popup.close()}>{t('Cancel')}</button>
        <button class="outline" disabled={busy} on:click={() => update('trash', item)}>
          {t('Move to Trash')}
        </button>
      </div>
    {:else}
      <div class="choices">
        <button disabled={busy} on:click={() => rename(item)}><Pencil />{t('Rename')}</button>
        <button disabled={busy} on:click={() => update('duplicate', item, copyName(item))}>
          <Copy />{t('Duplicate')}
        </button>
        <button
          disabled={loading}
          on:click={() => {
            save(item)
            popup.close()
          }}
        >
          <Download />{t('Save project')}
        </button>
        <button disabled={busy || item.id === active} on:click={() => (action = 'trash')}>
          <Trash2 />{t('Move to Trash')}
        </button>
      </div>
      {#if item.id === active}<small>{t('Open another design before moving this one to Trash.')}</small>{/if}
    {/if}
  {/if}
</dialog>

<style>
  .actionsDialog {
    width: min(360px, 92vw);
    padding: 22px;
  }
  .actionsDialog h2 {
    overflow-wrap: anywhere;
  }
  .actionsDialog small {
    margin: 4px 0 12px;
  }
  .actionsDialog .choices {
    display: grid;
    gap: 4px;
  }
  .actionsDialog .choices button {
    justify-content: start;
  }
  .actionsDialog form input {
    flex: 1;
    min-width: 100px;
  }
  .star[aria-pressed='true'] {
    color: #ffd27c;
  }
  .actionsDialog p[role='alert'] {
    color: #ffbf91;
  }

  .desk {
    width: 100%;
    max-width: none;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0;
    border: 0;
    border-radius: 0;
    padding: 0;
    background: #141619;
    overflow: hidden;
  }
  .desk::backdrop {
    background: #141619;
    backdrop-filter: none;
  }
  .shell {
    display: grid;
    grid-template-columns: clamp(195px, 17vw, 248px) minmax(0, 1fr);
    height: 100%;
    min-height: 0;
  }
  .rail,
  .body,
  .shortcuts {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .rail {
    padding: 0 15px 20px;
    background: #1b1e22;
    border-right: 1px solid var(--line);
    overflow: auto;
  }
  .logo,
  .privacy,
  .top,
  .find,
  .foot,
  .head,
  .caption,
  .meta,
  .meta label,
  form,
  .warning,
  .foot span {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .logo {
    font-size: 19px;
    font-weight: 710;
    letter-spacing: -0.05em;
    min-height: 74px;
    padding: 0 11px;
  }
  .logo svg,
  .chosen,
  .presets button :global(svg:first-child) {
    color: var(--accent);
  }
  .links {
    display: grid;
    gap: 4px;
    padding-top: 16px;
  }
  .rail button:not(.icon) {
    justify-content: start;
    padding: 0 13px;
    gap: 12px;
    min-height: 40px;
  }
  .links button[aria-current] {
    background: #224039;
    color: #7bf4d9;
    font-weight: 630;
  }
  .links button :global(svg) {
    width: 18px;
    height: 18px;
  }
  .shortcuts {
    margin-top: 24px;
    padding-top: 18px;
    border-top: 1px solid var(--line);
    min-height: auto;
  }
  .caption {
    justify-content: space-between;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.11em;
    font-weight: 670;
    color: #a8afb9;
    padding: 0 3px 4px 12px;
  }
  .shortcuts small {
    margin-left: auto;
  }
  .privacy {
    margin-top: auto;
    padding: 28px 11px 0;
    color: #aeb6bf;
    font-size: 12px;
  }
  .privacy :global(svg),
  .find :global(svg),
  .warning :global(svg),
  .foot :global(svg) {
    width: 17px;
    height: 17px;
    flex-shrink: 0;
  }
  .top {
    padding: 16px clamp(20px, 3vw, 60px);
    border-bottom: 1px solid var(--line);
    min-height: 74px;
    background: #191c20;
  }
  .resume {
    margin-left: -10px;
  }
  .find {
    margin-left: auto;
    width: min(34vw, 400px);
    background: #121416;
    color: #9da6ae;
    padding: 0 9px 0 12px;
    border: 1px solid #34393e;
    border-radius: 8px;
    min-height: 37px;
  }
  .find:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px #56dfbf20;
  }
  .find input {
    outline: none;
    border: 0;
    background: transparent;
    color: var(--light);
    width: 100%;
    min-width: 0;
  }
  .find input::placeholder,
  form input::placeholder {
    color: #9ba3ae;
  }
  .find input::-webkit-search-cancel-button {
    display: none;
  }
  .scroller {
    overflow: auto;
    flex: 1;
    scrollbar-color: #475057 transparent;
  }
  .inner {
    padding: clamp(24px, 3vw, 50px);
    max-width: 1690px;
    margin: auto;
  }
  .head {
    justify-content: space-between;
    margin-bottom: 22px;
  }
  .head div:first-child,
  .presets span,
  .groups span,
  .info,
  .meta label {
    min-width: 0;
  }
  .crumb {
    padding-left: 0;
    color: #abb3bc;
  }
  h1,
  h2 {
    font-size: clamp(23px, 2.1vw, 32px);
    font-weight: 640;
    letter-spacing: -0.045em;
    line-height: 1.18;
    margin: 0;
  }
  h2 {
    font-size: 21px;
  }
  .modes {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 9px;
    background: #202329;
    border: 1px solid var(--line);
  }
  .modes button {
    width: 34px;
    min-height: 28px;
    padding: 0;
    border-radius: 5px;
  }
  .modes button[aria-pressed='true'] {
    background: #3a4047;
    color: var(--light);
  }
  .sub {
    margin: 34px 0 16px;
  }
  .sub button {
    padding-right: 0;
    color: var(--accent);
  }
  .gallery,
  .groups,
  .presets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 225px), 1fr));
    gap: 20px;
  }
  .tile {
    min-width: 0;
    border-radius: 13px;
    border: 1px solid #34383f;
    background: #1e2125;
    overflow: hidden;
  }
  .tile:has(.design:hover:enabled),
  .groups button:hover:enabled,
  .presets button:hover:enabled {
    border-color: #718088;
  }
  .tile.current {
    border-color: #448b7a;
  }
  .design {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: 100%;
    padding: 0;
    gap: 0;
    color: var(--light);
    border: 0;
    text-align: left;
    border-radius: 0;
  }
  .design:focus-visible {
    outline-offset: -3px;
  }
  .art {
    display: grid;
    place-items: center;
    position: relative;
    aspect-ratio: 1.32;
    width: 100%;
    overflow: hidden;
    background: radial-gradient(ellipse at 50% 40%, #373945, #242731);
  }
  .tile:nth-child(4n + 2) .art {
    background: radial-gradient(ellipse at 50% 40%, #324b52, #1b2d36);
  }
  .tile:nth-child(4n + 3) .art {
    background: radial-gradient(ellipse at 50% 40%, #503649, #31232f);
  }
  .tile:nth-child(4n + 4) .art {
    background: radial-gradient(ellipse at 50% 40%, #3e4140, #26282c);
  }
  .art img {
    position: absolute;
    width: 82%;
    height: 82%;
    object-fit: contain;
    filter: drop-shadow(0 4px 5px #0002);
  }
  .titleline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 23px;
  }
  .tag {
    font-size: 11px;
    color: #aab2bd;
    white-space: nowrap;
  }
  .pending {
    color: #ffd39e;
  }
  .all {
    margin-left: auto;
    color: var(--accent);
  }
  .active {
    white-space: nowrap;
    display: flex;
    align-items: center;
    gap: 4px;
    color: #8ef6dd;
    background: #102e28eb;
    font-size: 11px;
    font-weight: 590;
    padding: 4px 8px;
    border-radius: 6px;
  }
  .active :global(svg) {
    width: 13px;
    height: 13px;
  }
  .info {
    padding: 15px 16px 10px;
  }
  b,
  .shortcuts span,
  small {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  b {
    font-weight: 615;
    font-size: 14px;
    letter-spacing: -0.022em;
    color: var(--light);
  }
  small {
    font-size: 12px;
    font-weight: 450;
    color: #aab2bd;
    line-height: 1.5;
  }
  b + small {
    margin-top: 5px;
  }
  .meta {
    gap: 4px;
    justify-content: space-between;
    margin: 0 9px 7px 16px;
    color: #b8c0c9;
  }
  .meta label {
    gap: 5px;
    flex: 1;
  }
  .meta :global(svg) {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
  }
  .meta select {
    background: var(--panel);
    border: 0;
    color: inherit;
    font: inherit;
    font-size: 12px;
    min-height: 32px;
    max-width: calc(100% - 24px);
    text-overflow: ellipsis;
    cursor: pointer;
    border-radius: 5px;
    padding: 2px;
  }
  .meta select:focus-visible {
    outline: 2px solid var(--accent);
  }
  .list {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .list .tile,
  .list .design {
    display: flex;
    align-items: center;
    flex-direction: row;
  }
  .list .design {
    justify-content: flex-start;
    min-width: 0;
    flex: 1;
  }
  .list .art {
    width: 90px;
    flex-shrink: 0;
  }
  .list .info {
    padding: 10px 15px;
  }
  .list .active {
    font-size: 0;
    padding: 2px;
    gap: 0;
  }
  .list .meta {
    margin: 0 10px 0 0;
    width: min(35%, 250px);
  }
  .groups,
  .presets {
    gap: 14px;
  }
  .groups button,
  .presets button {
    min-width: 0;
    text-align: left;
    padding: 13px;
    gap: 13px;
    justify-content: start;
    background: #1e2125;
    border: 1px solid #34383f;
    border-radius: 11px;
    min-height: 86px;
  }
  .cover {
    display: grid;
    place-items: center;
    flex: 0 0 56px;
    height: 56px;
    background: #30353d;
    border-radius: 8px;
  }
  .cover img {
    width: 48px;
    height: 48px;
    object-fit: contain;
  }
  .groups button > :global(svg:last-child),
  .presets button > :global(svg:last-child) {
    margin-left: auto;
    color: var(--faint);
  }
  .groups .add {
    justify-content: center;
    border-style: dashed;
    background: transparent;
  }
  .foot {
    justify-content: space-between;
    flex-wrap: wrap;
    padding: 12px clamp(20px, 3vw, 60px);
    color: #afb6c0;
    border-top: 1px solid var(--line);
    font-size: 12px;
    line-height: 1.5;
  }
  .foot span:first-child {
    color: var(--accent);
  }
  p,
  .warning {
    color: #bec6ce;
    margin: 0 0 18px;
    line-height: 1.65;
  }
  .empty {
    display: flex;
    align-items: center;
    flex-direction: column;
    gap: 15px;
    padding: 64px 8px;
    color: #c5cbd2;
  }
  .warning,
  form span {
    color: #ffbf91;
  }
  form {
    margin: 0 0 20px;
    flex-wrap: wrap;
  }
  form input {
    max-width: 100%;
    min-height: 36px;
    border: 1px solid #4b515a;
    border-radius: 7px;
    padding: 0 10px;
    background: var(--dark);
  }
  @media (min-width: 1180px) {
    .gallery:not(.list),
    .groups {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (max-width: 980px) {
    .shell {
      grid-template-columns: 165px minmax(0, 1fr);
    }
    .rail {
      padding: 0 8px 14px;
    }
    .top {
      gap: 4px;
      padding: 12px 16px;
    }
    .find {
      width: auto;
      min-width: 110px;
      flex: 1;
    }
    .gallery,
    .groups {
      gap: 12px;
    }
  }
  @media (max-width: 760px) {
    .shell {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .rail {
      padding: 6px 10px;
      border: 0;
    }
    .shortcuts,
    .privacy,
    .logo {
      display: none;
    }
    .links {
      display: flex;
      overflow: auto;
      padding: 4px;
    }
    .rail .links button:not(.icon) {
      padding: 0 9px;
      min-height: 34px;
      gap: 6px;
    }
    .top {
      flex-wrap: wrap;
      padding: 6px 14px 12px;
      min-height: 0;
    }
    .resume {
      margin-right: auto;
    }
    .find {
      order: 4;
      flex: 1 0 100%;
      margin: 5px 0 0;
    }
    .inner {
      padding: 18px 14px;
    }
    .head {
      flex-wrap: wrap;
    }
    .head:has(.all) > div:first-child {
      width: 100%;
    }
    .all {
      margin: 0 auto 0 0;
      padding-left: 0;
    }
    .active {
      font-size: 0;
      padding: 3px;
      gap: 0;
    }
    .foot {
      padding: 8px 14px;
      gap: 4px;
      font-size: 11px;
    }
    .gallery:not(.list),
    .groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .list .tile {
      display: block;
    }
    .list .meta {
      width: auto;
      margin: 0 8px 6px 12px;
    }
    .info {
      padding: 12px 9px 6px;
    }
    .info small {
      font-size: 11px;
      white-space: normal;
    }
    .meta {
      margin: 0 6px 4px 9px;
      gap: 3px;
    }
    .groups {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 420px) {
    .gallery:not(.list) {
      grid-template-columns: 1fr;
    }
    .top button {
      font-size: 12px;
      gap: 5px;
      padding: 0 6px;
    }
    .resume {
      margin-left: -4px;
    }
  }
</style>
