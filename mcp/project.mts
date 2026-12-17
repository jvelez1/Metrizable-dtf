// Fixed worker for the project adapter. No client-supplied paths, URLs or document bodies.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { applyEffect, effectFields, objectCount } from '../src/effectEdit'
import { editGarment, garmentActions, areaDocument } from '../src/garmentCommands'
import { areas } from '../src/garment'
import { load, pack } from '../src/files'
import { advance, base, check, full, header, heightMM, unconfirmed, type DocumentState } from '../src/model'

type Request = (action: string, body?: Blob | string) => Promise<Response>
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function keys(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  if (!object(value) || Object.keys(value).some((k) => !fields.includes(k))) throw Error('invalid_arguments')
}

function modify(doc: DocumentState, changes: unknown) {
  const printFields = Object.keys(full(base)).filter((k) => k !== 'pattern')
  keys(changes, [...printFields, ...effectFields])
  if (!Object.keys(changes).length || changes.shape === 'custom') throw Error('invalid_patch')
  const current = doc.snapshots[doc.cursor]
  const print = Object.fromEntries(Object.entries(changes).filter(([k]) => printFields.includes(k)))
  const next = { ...current, ...print }
  if (effectFields.some((k) => k in changes)) next.studio = applyEffect(current.studio, changes, doc.source)
  if ('shadows' in changes || 'highlights' in changes) {
    next.shadows ??= current.shadows ?? current.reduction
    next.highlights ??= current.highlights ?? current.reduction
  }
  if (next.shadows === next.reduction && next.highlights === next.reduction) {
    delete next.shadows
    delete next.highlights
  }
  for (const key of ['width', 'detailWidth', 'dot', 'wearSize']) {
    const mm = changes[key]
    if (typeof mm === 'number' && Math.abs(mm * 1000 - Math.round(mm * 1000)) > 1e-6)
      throw Error('invalid_patch')
  }
  const normalized = check(next)
  if (JSON.stringify(full(current)) === JSON.stringify(full(normalized))) throw Error('no_change')
  const edited = advance(doc, normalized)
  edited.aiSteps = [...(edited.aiSteps ?? []), edited.cursor]
  return edited
}

function inspect(doc: DocumentState, engine: string) {
  const settings = doc.snapshots[doc.cursor]
  const command = header(settings, doc.source)
  const p = spawnSync(engine, ['batch-render'], {
    input: Buffer.from(command.buffer),
    timeout: 5000,
    maxBuffer: 4096,
  })
  if (p.status === 0 && p.stdout?.length === command.byteLength) {
    const output = { widthPx: p.stdout.readUInt32LE(48), heightPx: p.stdout.readUInt32LE(52) }
    return { output }
  }
  if (p.status === 11 || p.status === 12 || p.status === 13)
    return { blocked: p.status === 12 ? 'lpi' : p.status === 13 ? 'size' : 'range' }
  throw Error('unavailable')
}

export async function execute(op: string, args: unknown, request: Request, engine: string) {
  async function send(action: string, body?: string | Blob) {
    const response = await request(action, body)
    if (!response.ok) {
      const reason: Record<number, string> = {
        401: 'not_authorized',
        403: 'not_authorized',
        404: 'not_found',
        409: 'stale',
        503: 'busy',
      }
      throw Error(reason[response.status] || 'request_rejected')
    }
    return response
  }
  if (op === 'search') {
    keys(args, ['query'])
    if (
      typeof args.query !== 'string' ||
      Buffer.byteLength(args.query) > 256 ||
      /[\x00-\x1f]/.test(args.query)
    )
      throw Error('invalid_arguments')
    const result: unknown = await (await send('search', args.query)).json()
    if (!object(result) || !Array.isArray(result.items)) throw Error('unavailable')
    return { ...result, items: result.items.slice(0, 50), truncated: result.items.length > 50 }
  }
  const garmentEdit=garmentActions.some(a=>a===op)
  if (!garmentEdit && !['inspect', 'edit', 'undo', 'redo', 'import', 'variant'].includes(op)) throw Error('invalid_arguments')
  const fields = ['grantId', 'revision']
  if (op !== 'import') fields.push('designId')
  if (op === 'edit'||garmentEdit) fields.push('changes')
  if (op === 'variant') fields.push('name')
  keys(args, fields)
  const { grantId, revision, designId } = args
  if (
    typeof grantId !== 'string' ||
    !/^[a-f0-9]{32}$/.test(grantId) ||
    typeof revision !== 'string' ||
    !/^\d{1,20}$/.test(revision)
  )
    throw Error('invalid_arguments')
  const version = grantId + '/' + revision
  if (op === 'import') return (await send('import/' + version)).json()
  if (typeof designId !== 'number' || !Number.isSafeInteger(designId) || !designId)
    throw Error('invalid_arguments')
  const target = version + '/' + designId
  if (op === 'variant') {
    const name = args.name
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 64 || /[\x00-\x1f\x7f]/.test(name))
      throw Error('invalid_arguments')
    return (await send('variant/' + target, name.trim())).json()
  }
  const bytes = await (await send('read/' + target)).arrayBuffer()
  let doc = await load('saved.mdtf', new Uint8Array(bytes))
  if (garmentEdit) {
    try {
      doc=await editGarment(doc,op,args.changes,async id=>{
        if(id===designId) throw Error('invalid_patch')
        const bytes=await (await send('read/'+version+'/'+id)).arrayBuffer()
        return load('artwork.mdtf',new Uint8Array(bytes))
      })
      const g=doc.snapshots[doc.cursor].garment
      if(g)for(const z of areas(g)){
        const {source, settings}=areaDocument(doc,z)
        if(inspect({...source,cursor:0,snapshots:[settings]},engine).blocked)throw Error('invalid_patch')
      }
    } catch(e) {
      if(e instanceof Error && ['no_change','not_found','not_authorized','stale','busy','unavailable'].includes(e.message))throw e
      throw Error('invalid_patch')
    }
  }
  if (op === 'edit') {
    try {
      doc = modify(doc, args.changes)
    } catch (e) {
      if (e instanceof Error && e.message === 'no_change') throw e
      throw Error('invalid_patch')
    }
  }
  if (op === 'undo' || op === 'redo') {
    doc.cursor += op === 'undo' ? -1 : 1
    if (!doc.snapshots[doc.cursor]) throw Error('history_unavailable')
  }
  const plan = inspect(doc, engine)
  if (op === 'edit' && plan.blocked) throw Error('invalid_patch')
  const settings = doc.snapshots[doc.cursor]
  const report = {
    settings,
    svgObjectCount: objectCount(doc.source),
    heightMM: heightMM(settings, doc.source),
    ...plan,
    profile: 'DTF reference',
    supplierVerified: false,
    pixelChecks: 'pending',
    sizeNeedsConfirmation: unconfirmed(doc),
    canUndo: doc.cursor > 0,
    canRedo: doc.cursor + 1 < doc.snapshots.length,
  }
  if (op === 'inspect') return { grantId, revision, designId, ...report }
  const body = await pack(doc)
  // Reopen before committing so a history or size limit cannot strand the design.
  await load('saved.mdtf', new Uint8Array(await body.arrayBuffer()))
  const receipt: unknown = await (await send('save/' + target, body)).json()
  if (!object(receipt)) throw Error('unavailable')
  return { ...receipt, ...report }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const key = readFileSync('/run/secrets/romy-project', 'utf8')
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error('not_authorized')
    const { DOMParser, XMLSerializer } = new JSDOM('').window
    Object.assign(globalThis, { DOMParser, XMLSerializer })
    const request: Request = (op, body = '') =>
      fetch('http://127.0.0.1:8080/api/project/' + op, {
        headers: { Authorization: 'Project ' + key },
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
    const output = await execute(
      process.argv[2],
      JSON.parse(readFileSync(0, 'utf8')),
      request,
      '/app/romy-dtf',
    )
    process.stdout.write(JSON.stringify(output))
  } catch (e) {
    const safe = [
      'not_authorized',
      'not_found',
      'stale',
      'busy',
      'request_rejected',
      'invalid_arguments',
      'invalid_patch',
      'no_change',
      'history_unavailable',
      'project',
      'damaged',
    ]
    process.stdout.write(
      JSON.stringify({ error: e instanceof Error && safe.includes(e.message) ? e.message : 'unavailable' }),
    )
  }
}
