import type { LoggedEvent, TurnUsage } from '@shared/protocol.ts'

export interface ToolItem {
  type: 'tool'
  key: string
  id: string
  title: string
  kind: string
  status: string
  content: any[]
  locations: { path: string; line?: number }[]
  rawInput?: any
}
export type Item =
  | { type: 'user'; key: string; text: string; label?: string; at: string }
  | { type: 'message'; key: string; text: string }
  | { type: 'thought'; key: string; text: string }
  | ToolItem
  | { type: 'plan'; key: string; entries: { content: string; status: string; priority?: string }[] }
  | {
      type: 'permission'
      key: string
      id: string
      toolCall: any
      options: { optionId: string; name: string; kind: string }[]
      resolved: string | null
      tool?: ToolItem
    }
  | {
      type: 'elicitation'
      key: string
      id: string
      message: string
      schema: any
      resolved: string | null
    }
  | { type: 'notice'; key: string; level: 'info' | 'error'; text: string }
  | { type: 'files'; key: string; paths: string[] }
  | { type: 'turn_end'; key: string; stopReason: string; usage?: TurnUsage; work: TurnWork }

/** What a turn did, from its tool calls (not from what the agent wrote about it). */
export interface TurnWork {
  commands: { title: string; status: string }[]
  files: string[]
}

/** Tokens summed over the turns of the current agent session. */
export interface UsageTotals {
  turns: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  thought: number
}
const noUsage = (): UsageTotals => ({
  turns: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  thought: 0
})

/** Tool titles are often the raw shell command: drop backticks and a leading `cd <dir> &&`. */
export const cleanTitle = (t: string) =>
  t
    .trim()
    .replace(/^`+|`+$/g, '')
    .replace(/^cd\s+("[^"]+"|'[^']+'|\S+)\s*(&&|;)\s*/, '')

const textOf = (c: any) => (c?.type === 'text' ? String(c.text ?? '') : '')

/**
 * Aviso con el que empieza cada sesión del agente. Depende de los textos que emite
 * AgentSession.start() en src/main/core/acp/hub.ts («New X session started.» /
 * «Resumed X session.»): si cambian allí, hay que cambiarlos aquí.
 */
export const SESSION_START = /^(New .+ session started|Resumed .+ session)\.$/

/**
 * Índice del primer evento visible del panel: lo anterior queda plegado bajo
 * «Earlier history». Es el máximo entre el último aviso de inicio de sesión (que
 * sigue visible, como primera línea de la sesión) y el evento siguiente al último
 * con `at <= clearedAt` (la marca de «Clear panel»). Se compara por `at` y no por
 * `seq` porque `seq` vuelve a empezar en 1 cuando una sesión nueva borra el log:
 * una marca antigua nunca oculta los eventos de una sesión nueva.
 */
export function historyCut(entries: LoggedEvent[], clearedAt?: string | null): number {
  let cut = 0
  for (let i = 0; i < entries.length; i++) {
    const { at, event: e } = entries[i]
    if (e.kind === 'notice' && SESSION_START.test(e.text)) cut = Math.max(cut, i)
    if (clearedAt && at <= clearedAt) cut = Math.max(cut, i + 1)
  }
  return cut
}

/**
 * Fold the raw event log into display items (streamed chunks merged, tool calls updated in place).
 * `cut` (de historyCut) separa lo plegado: `items.slice(0, visibleFrom)` es el historial
 * anterior. Nada se fusiona a través del corte; `pending`, `busySince` y `totals` se
 * calculan sobre todo el log.
 */
export function fold(
  entries: LoggedEvent[],
  cut = 0
): {
  items: Item[]
  pending: Item[]
  busySince: string | null
  totals: UsageTotals
  visibleFrom: number
} {
  const items: Item[] = []
  const tools = new Map<string, ToolItem>()
  // Interaction ids restart with each agent process (p1, p2, …), so a
  // resolution belongs to the latest request with that id *before* it,
  // not to any request with the same id. Key resolutions by request seq.
  const resolvedBySeq = new Map<number, string>()
  const latestReq = new Map<string, number>()
  for (const { seq, event } of entries) {
    if (event.kind === 'permission' || event.kind === 'elicitation') latestReq.set(event.id, seq)
    else if (event.kind === 'interaction_resolved') {
      const req = latestReq.get(event.id)
      if (req !== undefined) {
        resolvedBySeq.set(req, event.summary)
        latestReq.delete(event.id)
      }
    }
  }

  let last: Item | undefined
  let plan: Extract<Item, { type: 'plan' }> | null = null
  // con todo el log plegado (cut === entries.length) no queda nada visible
  let visibleFrom = cut > 0 && cut >= entries.length ? Infinity : 0
  let busySince: string | null = null
  let totals = noUsage()
  // tool calls and file writes of the turn in progress
  let turnTools: ToolItem[] = []
  let turnWrites: string[] = []
  const turnEnds: {
    item: Extract<Item, { type: 'turn_end' }>
    tools: ToolItem[]
    writes: string[]
  }[] = []

  for (let i = 0; i < entries.length; i++) {
    const { seq, at, event: e } = entries[i]
    const key = String(seq)
    last = items.at(-1)
    if (i === cut && cut > 0) {
      // lo visible empieza aquí: un trozo de mensaje o un file_write no se pega a lo plegado
      last = undefined
      plan = null
      visibleFrom = items.length
    }
    switch (e.kind) {
      case 'user':
        items.push({ type: 'user', key, text: e.text, label: e.label, at })
        turnTools = []
        turnWrites = []
        plan = null
        busySince = at
        break
      case 'turn_end':
        {
          const item: Extract<Item, { type: 'turn_end' }> = {
            type: 'turn_end',
            key,
            stopReason: e.stopReason,
            usage: e.usage,
            work: { commands: [], files: [] }
          }
          items.push(item)
          turnEnds.push({ item, tools: turnTools, writes: turnWrites })
          turnTools = []
          turnWrites = []
        }
        busySince = null
        if (e.usage) {
          totals.turns++
          totals.input += e.usage.input
          totals.output += e.usage.output
          totals.cacheRead += e.usage.cacheRead ?? 0
          totals.cacheWrite += e.usage.cacheWrite ?? 0
          totals.thought += e.usage.thought ?? 0
        }
        break
      case 'notice':
        items.push({ type: 'notice', key, level: e.level, text: e.text })
        if (/^New .* session started\./.test(e.text)) totals = noUsage() // a fresh session starts counting again
        break
      case 'file_write':
        turnWrites.push(e.path)
        if (last?.type === 'files') {
          if (!last.paths.includes(e.path)) last.paths.push(e.path)
        } else items.push({ type: 'files', key, paths: [e.path] })
        break
      case 'permission':
        items.push({
          type: 'permission',
          key,
          id: e.id,
          toolCall: e.toolCall,
          options: e.options,
          resolved: resolvedBySeq.get(seq) ?? null,
          tool: tools.get(e.toolCall?.toolCallId)
        })
        break
      case 'elicitation':
        items.push({
          type: 'elicitation',
          key,
          id: e.id,
          message: e.message,
          schema: e.schema,
          resolved: resolvedBySeq.get(seq) ?? null
        })
        break
      case 'update': {
        const u = e.update
        const k = u.sessionUpdate
        if (k === 'agent_message_chunk') {
          if (last?.type === 'message') last.text += textOf(u.content)
          else items.push({ type: 'message', key, text: textOf(u.content) })
        } else if (k === 'agent_thought_chunk') {
          if (last?.type === 'thought') last.text += textOf(u.content)
          else items.push({ type: 'thought', key, text: textOf(u.content) })
        } else if (k === 'tool_call' || k === 'tool_call_update') {
          let t = tools.get(u.toolCallId)
          if (!t) {
            t = {
              type: 'tool',
              key,
              id: u.toolCallId,
              title: 'Tool',
              kind: 'other',
              status: 'pending',
              content: [],
              locations: []
            }
            tools.set(u.toolCallId, t)
            items.push(t)
            turnTools.push(t)
          }
          if (u.title) t.title = cleanTitle(u.title)
          if (u.kind) t.kind = u.kind
          if (u.status) t.status = u.status
          if (Array.isArray(u.content)) t.content = u.content
          if (Array.isArray(u.locations)) t.locations = u.locations
          if (u.rawInput !== undefined) t.rawInput = u.rawInput
        } else if (k === 'plan') {
          if (plan) plan.entries = u.entries ?? []
          else {
            plan = { type: 'plan', key, entries: u.entries ?? [] }
            items.push(plan)
          }
        }
        break
      }
    }
  }
  // summarise each turn now that every tool call has its final status
  for (const { item, tools: ts, writes } of turnEnds) item.work = turnWork(ts, writes)
  // permissions that arrived before their tool card was known
  for (const it of items)
    if (it.type === 'permission' && !it.tool) it.tool = tools.get(it.toolCall?.toolCallId)
  const pending = items.filter(
    (i) => (i.type === 'permission' || i.type === 'elicitation') && !i.resolved
  )
  return { items, pending, busySince, totals, visibleFrom: Math.min(visibleFrom, items.length) }
}

const EDIT_KINDS = new Set(['edit', 'delete', 'move'])

/** Commands a turn ran (with their final status) and the files it changed, from its tool calls and ACP file writes. */
export function turnWork(tools: ToolItem[], writes: string[]): TurnWork {
  const commands = tools
    .filter((t) => t.kind === 'execute')
    .map((t) => ({ title: t.title, status: t.status }))
  const files: string[] = []
  const add = (p: unknown) => {
    if (typeof p === 'string' && p && !files.includes(p)) files.push(p)
  }
  for (const t of tools) {
    if (!EDIT_KINDS.has(t.kind)) continue
    for (const l of t.locations) add(l.path)
    for (const c of t.content) if (c?.type === 'diff') add(c.path)
  }
  for (const w of writes) add(w)
  return { commands, files }
}
