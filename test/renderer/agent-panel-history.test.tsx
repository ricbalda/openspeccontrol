// @vitest-environment jsdom
// AgentPanel: el historial anterior a la sesión actual queda plegado bajo
// «Earlier history» y «Clear panel» pliega lo que se ve, sin borrar el log ni
// tocar la sesión del agente (la marca vive en localStorage, por repo).

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentEvent, LoggedEvent, SessionState, SessionStatus } from '@shared/protocol.ts'
import { AgentPanel } from '../../src/renderer/src/panes/AgentPanel.tsx'
import { activateRepo, clearTranscriptView, useStore } from '../../src/renderer/src/store.ts'
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

const A = 'C:/repos/app'
const B = 'C:/repos/blog'

window.osc = {
  send: () => {},
  onMessage: () => () => {},
  changes: () =>
    Promise.resolve({ active: [], archived: [], specs: [], workflows: [], reviewInRepo: false }),
  git: () => Promise.resolve({ repo: false, branch: null, base: null, onBase: false }),
  file: () => Promise.resolve({ content: '' }),
  review: () => Promise.resolve({ comments: [], rounds: [] })
} as unknown as typeof window.osc

const logAt = (...events: AgentEvent[]): LoggedEvent[] =>
  events.map((event, i) => ({
    seq: i + 1,
    at: new Date(Date.UTC(2026, 0, 2, 0, 0, i)).toISOString(),
    event
  }))

const reply = (text: string): AgentEvent =>
  ({
    kind: 'update',
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
  }) as AgentEvent

// una sesión anterior reanudada: «old question» es historial, «new question» la actual
const resumedLog = () =>
  logAt(
    { kind: 'notice', level: 'info', text: 'New Claude session started.' },
    { kind: 'user', text: 'old question' },
    reply('old answer'),
    { kind: 'turn_end', stopReason: 'end_turn' },
    { kind: 'notice', level: 'info', text: 'Resumed Claude session.' },
    { kind: 'user', text: 'new question' },
    reply('new answer'),
    { kind: 'turn_end', stopReason: 'end_turn' }
  )

const session = (status: SessionStatus): SessionState => ({
  repo: A,
  agent: 'claude',
  status,
  sessionId: 's1',
  configOptions: [],
  pendingInteractions: 0,
  context: null
})

function arrange(events: LoggedEvent[], status: SessionStatus = 'ready') {
  useStore.setState({
    repo: A,
    openRepos: [A],
    views: {},
    repos: [{ id: A, name: 'app', root: 'C:/repos', rel: 'app', openspec: true, session: null }],
    agents: [],
    session: session(status),
    events,
    transcriptClearedAt: null
  })
}

let root: Root | null = null
function render(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  act(() => root!.render(<AgentPanel />))
  return el
}

const earlierBar = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Earlier history'))
const clearButton = (el: HTMLElement) =>
  el.querySelector<HTMLButtonElement>('button[aria-label="Clear panel (the history stays)"]')!

beforeEach(() => localStorage.clear())
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

describe('AgentPanel: earlier history', () => {
  it('folds what came before the current session and expands it on demand', () => {
    arrange(resumedLog())
    const el = render()
    expect(el.textContent).not.toContain('old question')
    expect(el.textContent).toContain('new question')
    expect(el.textContent).toContain('Resumed Claude session.')
    const bar = earlierBar(el)!
    expect(bar.textContent).toContain('1 turn')
    expect(bar.getAttribute('aria-expanded')).toBe('false')

    act(() => bar.click())
    expect(el.textContent).toContain('old question')
    expect(earlierBar(el)!.getAttribute('aria-expanded')).toBe('true')

    act(() => earlierBar(el)!.click())
    expect(el.textContent).not.toContain('old question')
  })

  it('shows no bar when the whole log is the current session', () => {
    arrange(
      logAt({ kind: 'notice', level: 'info', text: 'New Claude session started.' }, reply('hi'))
    )
    const el = render()
    expect(earlierBar(el)).toBeUndefined()
  })

  it('Clear panel folds everything shown, remembers it per repo and keeps the log', () => {
    const events = resumedLog()
    arrange(events)
    const el = render()
    act(() => clearButton(el).click())
    expect(el.textContent).not.toContain('new question')
    expect(earlierBar(el)!.textContent).toContain('2 turns')
    expect(useStore.getState().events).toHaveLength(events.length) // nada se borra
    expect(localStorage.getItem(`transcript-cleared:${A}`)).toBe(events.at(-1)!.at)
    expect(clearButton(el).disabled).toBe(true) // ya no queda nada visible

    // lo que llega después se ve con normalidad
    const next: LoggedEvent = {
      seq: events.length + 1,
      at: new Date(Date.UTC(2026, 0, 2, 0, 1, 0)).toISOString(),
      event: { kind: 'user', text: 'after clear' }
    }
    act(() => useStore.setState({ events: [...events, next] }))
    expect(el.textContent).toContain('after clear')
  })

  it('cannot clear while the agent is working', () => {
    arrange(resumedLog(), 'busy')
    const el = render()
    expect(clearButton(el).disabled).toBe(true)
  })
})

describe('store: transcriptClearedAt', () => {
  it('activateRepo loads the mark of the repo it activates', () => {
    localStorage.setItem(`transcript-cleared:${B}`, '2026-01-02T00:00:05.000Z')
    arrange([])
    useStore.setState({ openRepos: [A, B] })
    activateRepo(B)
    expect(useStore.getState().transcriptClearedAt).toBe('2026-01-02T00:00:05.000Z')
    activateRepo(A)
    expect(useStore.getState().transcriptClearedAt).toBeNull()
  })

  it('clearTranscriptView does nothing without events', () => {
    arrange([])
    clearTranscriptView()
    expect(useStore.getState().transcriptClearedAt).toBeNull()
    expect(localStorage.getItem(`transcript-cleared:${A}`)).toBeNull()
  })
})
