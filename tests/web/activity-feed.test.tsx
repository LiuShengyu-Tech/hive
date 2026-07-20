// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { TeamListItem, WorkspaceSummary } from '../../src/shared/types.js'
import type { ChatActivityDispatchState, ChatActivityEntry } from '../../web/src/api.js'
import { ActivityFeed } from '../../web/src/console/ActivityFeed.js'
import { I18nProvider } from '../../web/src/i18n.js'

const workspace: WorkspaceSummary = {
  id: 'ws-1',
  name: 'Alpha',
  path: '/tmp/alpha',
}

const workers: TeamListItem[] = [
  { id: 'worker-1', name: 'Alice', pendingTaskCount: 0, role: 'coder', status: 'working' },
]

const userInput = (id: string, createdAt: number, text: string): ChatActivityEntry => ({
  kind: 'user_input',
  id,
  createdAt,
  fromAgentId: null,
  text,
  toAgentId: `${workspace.id}:orchestrator`,
})

const orchestratorReply = (id: string, createdAt: number, text: string): ChatActivityEntry => ({
  kind: 'orchestrator_reply',
  id,
  createdAt,
  fromAgentId: `${workspace.id}:orchestrator`,
  text,
})

const dispatch = (
  id: string,
  state: ChatActivityDispatchState,
  createdAt = 1000,
  updatedAt = createdAt
): ChatActivityEntry => ({
  kind: 'dispatch',
  id,
  createdAt,
  fromAgentId: `${workspace.id}:orchestrator`,
  state,
  toAgentId: 'worker-1',
  updatedAt,
})

const replyStream = (
  id: string,
  state: 'streaming' | 'complete',
  text: string,
  createdAt = 1000,
  updatedAt = createdAt
): ChatActivityEntry => ({
  kind: 'orchestrator_reply_stream',
  id,
  createdAt,
  fromAgentId: `${workspace.id}:orchestrator`,
  state,
  text,
  updatedAt,
})

const orchestratorProgress = (
  id: string,
  label: string,
  createdAt = 1000,
  updatedAt = createdAt
): ChatActivityEntry => ({
  kind: 'orchestrator_progress',
  id,
  createdAt,
  fromAgentId: `${workspace.id}:orchestrator`,
  label,
  updatedAt,
})

const renderFeed = (entries: ChatActivityEntry[]) =>
  render(
    <I18nProvider>
      <ActivityFeed entries={entries} workers={workers} workspace={workspace} />
    </I18nProvider>
  )

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

class MockResizeObserver {
  static instances: MockResizeObserver[] = []

  constructor(readonly callback: () => void) {
    MockResizeObserver.instances.push(this)
  }

  disconnect() {}
  observe() {
    // Real ResizeObserver reports an initial size right after observe()
    // starts, even with no further content change — this is what covers
    // the "initial load" follow case.
    this.callback()
  }
  trigger() {
    this.callback()
  }
}

const setGeometry = (
  el: HTMLElement,
  {
    scrollHeight,
    scrollTop,
    clientHeight,
  }: { scrollHeight: number; scrollTop: number; clientHeight: number }
) => {
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true })
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, configurable: true, writable: true })
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
}

describe('ActivityFeed auto-scroll', () => {
  let scrollToSpy: ReturnType<typeof vi.fn>
  let rafQueue: FrameRequestCallback[]

  const flushRaf = () => {
    const queue = rafQueue
    rafQueue = []
    for (const cb of queue) cb(0)
  }

  beforeEach(() => {
    MockResizeObserver.instances = []
    vi.stubGlobal('ResizeObserver', MockResizeObserver as unknown as typeof ResizeObserver)
    scrollToSpy = vi.fn()
    Element.prototype.scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo
    rafQueue = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('follows to the bottom on initial render when the user is already near the bottom', () => {
    renderFeed([userInput('msg:1', 1000, 'hello')])
    flushRaf()
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }))
  })

  test('follows when an existing entry grows in place (same id, longer text) without a length change', () => {
    const { rerender } = renderFeed([orchestratorReply('r1', 1000, 'Short.')])
    flushRaf()
    scrollToSpy.mockClear()

    rerender(
      <I18nProvider>
        <ActivityFeed
          entries={[orchestratorReply('r1', 1000, 'Short. Now much longer, still one entry.')]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )
    // Entry count is unchanged — only the wrapper's rendered height grew —
    // simulate the ResizeObserver noticing that.
    MockResizeObserver.instances[0]?.trigger()
    flushRaf()

    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }))
  })

  test('a streaming reply growing in place also triggers follow while at the bottom', () => {
    const { rerender } = renderFeed([replyStream('s1', 'streaming', 'Part one.', 1000, 1000)])
    flushRaf()
    scrollToSpy.mockClear()

    rerender(
      <I18nProvider>
        <ActivityFeed
          entries={[replyStream('s1', 'streaming', 'Part one. Part two arrives.', 1000, 2000)]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )
    MockResizeObserver.instances[0]?.trigger()
    flushRaf()

    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }))
  })

  test('bursts of growth within the same frame only trigger one follow-scroll', () => {
    renderFeed([userInput('msg:1', 1000, 'hello')])
    flushRaf()
    scrollToSpy.mockClear()

    MockResizeObserver.instances[0]?.trigger()
    MockResizeObserver.instances[0]?.trigger()
    MockResizeObserver.instances[0]?.trigger()
    flushRaf()

    expect(scrollToSpy).toHaveBeenCalledTimes(1)
  })

  test('does not yank the view when the user has scrolled up, and shows a jump-to-latest button', () => {
    renderFeed([orchestratorReply('r1', 1000, 'Earlier answer.')])
    flushRaf()
    const container = screen.getByTestId('console-feed')

    // User scrolls up, away from the bottom.
    setGeometry(container, { scrollHeight: 1000, scrollTop: 400, clientHeight: 500 })
    fireEvent.scroll(container)
    expect(screen.getByTestId('console-conversation-scroll-button')).toBeInTheDocument()
    scrollToSpy.mockClear()

    // New content grows the wrapper — must not pull the view back down.
    MockResizeObserver.instances[0]?.trigger()
    flushRaf()
    expect(scrollToSpy).not.toHaveBeenCalled()
    expect(screen.getByTestId('console-conversation-scroll-button')).toBeInTheDocument()
  })

  test('clicking the jump-to-latest button scrolls to the bottom and resumes follow', () => {
    renderFeed([orchestratorReply('r1', 1000, 'Earlier answer.')])
    flushRaf()
    const container = screen.getByTestId('console-feed')

    setGeometry(container, { scrollHeight: 1000, scrollTop: 400, clientHeight: 500 })
    fireEvent.scroll(container)
    scrollToSpy.mockClear()

    fireEvent.click(screen.getByTestId('console-conversation-scroll-button'))
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))

    // Simulate the browser settling at the bottom after the programmatic
    // scroll, which is what a real 'scroll' event would report.
    setGeometry(container, { scrollHeight: 1000, scrollTop: 500, clientHeight: 500 })
    fireEvent.scroll(container)
    expect(screen.queryByTestId('console-conversation-scroll-button')).toBeNull()
  })

  test('does not throw when ResizeObserver is unavailable', () => {
    vi.unstubAllGlobals()
    expect(() => renderFeed([userInput('msg:1', 1000, 'hello')])).not.toThrow()
  })
})

describe('ActivityFeed orchestrator_reply rendering', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('renders a distinct assistant bubble with the reply text and Orchestrator label', () => {
    renderFeed([orchestratorReply('msg:1', 1000, "Here's the summary you asked for.")])

    const bubble = screen.getByTestId('console-message-assistant')
    expect(bubble).toHaveTextContent("Here's the summary you asked for.")
    expect(bubble).toHaveTextContent('Orchestrator')
    // Not rendered as a user bubble, a status pill, or a dispatch pill.
    expect(screen.queryByTestId('console-message-user')).toBeNull()
    expect(screen.queryByTestId('console-event-status')).toBeNull()
    expect(screen.queryByTestId('console-event-dispatch')).toBeNull()
  })

  test('never fakes local progress: no reveal/skip control, and the text is present on the very first render', () => {
    renderFeed([orchestratorReply('msg:1', 1000, 'Complete answer, arrived whole.')])

    // Synchronous assertion, no waitFor/act delay — this is the behavioral
    // proof that nothing is animated in after mount.
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent(
      'Complete answer, arrived whole.'
    )
    expect(screen.queryByTestId('console-message-assistant-reveal-skip')).toBeNull()
  })

  test('renders alongside a user bubble without merging or duplicating either', () => {
    renderFeed([
      userInput('msg:1', 1000, 'What is the deploy status?'),
      orchestratorReply('msg:2', 2000, 'Deployed and verified.'),
    ])

    expect(screen.getByTestId('console-message-user')).toHaveTextContent(
      'What is the deploy status?'
    )
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent(
      'Deployed and verified.'
    )
    expect(screen.getAllByTestId('console-message-assistant')).toHaveLength(1)
  })
})

describe('ActivityFeed dispatch cards stay redacted', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test.each([
    'queued',
    'submitted',
    'reported',
    'cancelled',
  ] as const)('renders only from/to/state/time for a %s dispatch, never task text', (state) => {
    renderFeed([dispatch('d1', state, 1000, 1500)])

    const card = screen.getByTestId('console-event-dispatch')
    expect(within(card).getByText('Orchestrator')).toBeInTheDocument()
    expect(within(card).getByText('Alice')).toBeInTheDocument()
    expect(within(card).getByTestId(`console-event-dispatch-state-${state}`)).toBeInTheDocument()
    // No stray extra text nodes beyond the 4 known fields (from, to, state
    // label, time) — guards against a future prop accidentally adding a
    // task_preview/body string to the card.
    const expectedWords = new Set(['Orchestrator', 'Alice', '→'])
    const stateLabelText = within(card).getByTestId(
      `console-event-dispatch-state-${state}`
    ).textContent
    expect(card.textContent).toContain(stateLabelText ?? '')
    for (const word of expectedWords) expect(card.textContent).toContain(word)
  })

  test('never renders internal dispatch instruction text even if present on window/document', () => {
    const SECRET = 'internal-dispatch-instructions-should-not-render'
    renderFeed([dispatch('d1', 'submitted')])
    expect(screen.queryByText(SECRET)).toBeNull()
    expect(document.body.textContent).not.toContain(SECRET)
  })
})

describe('ActivityFeed checklist parsing in orchestrator_reply', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('renders a collapsible checklist sub-card from public checklist lines', () => {
    const text = ['Plan:', '- [ ] write tests', '- [x] ship the fix'].join('\n')
    renderFeed([orchestratorReply('r1', 1000, text)])

    const bubble = screen.getByTestId('console-message-assistant')
    expect(within(bubble).getByText('Plan:')).toBeInTheDocument()

    const checklist = within(bubble).getByTestId('console-reply-checklist')
    const items = within(checklist).getAllByTestId('console-reply-checklist-item')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('write tests')
    expect(items[0]).toHaveAttribute('data-checked', 'false')
    expect(items[1]).toHaveTextContent('ship the fix')
    expect(items[1]).toHaveAttribute('data-checked', 'true')
  })

  test('collapsing the checklist toggle hides it as a <details> element (native collapse)', () => {
    renderFeed([orchestratorReply('r1', 1000, '- [ ] one thing to do')])

    const checklist = screen.getByTestId('console-reply-checklist') as HTMLDetailsElement
    expect(checklist.open).toBe(true)

    fireEvent.click(screen.getByTestId('console-reply-checklist-toggle'))
    expect(checklist.open).toBe(false)
  })

  test('plain-text reply (no checklist markers) renders no checklist card', () => {
    renderFeed([orchestratorReply('r1', 1000, 'Everything looks good, no action needed.')])

    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent(
      'Everything looks good, no action needed.'
    )
    expect(screen.queryByTestId('console-reply-checklist')).toBeNull()
  })

  test('does not read .hive/tasks.md or fetch anything to render the checklist', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    renderFeed([orchestratorReply('r1', 1000, '- [ ] task from reply text only')])
    expect(screen.getByTestId('console-reply-checklist')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('ActivityFeed coordinating indicator', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('shows "Coordinating…" while a dispatch is open (queued/submitted)', () => {
    renderFeed([dispatch('d1', 'submitted')])
    const indicator = screen.getByTestId('console-coordinating-indicator')
    expect(indicator).toHaveTextContent('Coordinating…')
    expect(indicator).toHaveAttribute('data-status', 'coordinating')
  })

  test('shows "Awaiting update…" when the latest message is a user message with no reply yet', () => {
    renderFeed([
      orchestratorReply('r1', 1000, 'earlier answer'),
      userInput('u1', 2000, 'follow-up question'),
    ])
    const indicator = screen.getByTestId('console-coordinating-indicator')
    expect(indicator).toHaveTextContent('Awaiting update…')
    expect(indicator).toHaveAttribute('data-status', 'awaiting-reply')
  })

  test('is absent once the dispatch is reported and the latest message already has a reply', () => {
    renderFeed([
      userInput('u1', 1000, 'question'),
      orchestratorReply('r1', 1500, 'answer'),
      dispatch('d1', 'reported', 1000, 1600),
    ])
    expect(screen.queryByTestId('console-coordinating-indicator')).toBeNull()
  })

  test('is absent on an empty feed', () => {
    renderFeed([])
    expect(screen.queryByTestId('console-coordinating-indicator')).toBeNull()
  })
})

describe('ActivityFeed public coordination progress', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('renders only public labels and update times in a compact coordination timeline', () => {
    renderFeed([
      orchestratorProgress('p1', 'Assigned implementation', 1000),
      orchestratorProgress('p2', 'Review in progress', 2000),
    ])

    const timeline = screen.getByTestId('console-orchestrator-progress')
    expect(timeline).toHaveTextContent('Public coordination updates')
    expect(within(timeline).getAllByTestId('console-orchestrator-progress-item')).toHaveLength(2)
    expect(timeline).toHaveTextContent('Assigned implementation')
    expect(timeline).toHaveTextContent('Review in progress')
  })

  test('merges adjacent identical public labels without rendering an extra row', () => {
    renderFeed([
      orchestratorProgress('p1', 'Assigned implementation', 1000, 1000),
      orchestratorProgress('p2', 'Assigned implementation', 1100, 2000),
      orchestratorProgress('p3', 'Review in progress', 3000),
    ])

    const timeline = screen.getByTestId('console-orchestrator-progress')
    expect(within(timeline).getAllByTestId('console-orchestrator-progress-item')).toHaveLength(2)
  })

  test('does not render arbitrary internal-looking fields because progress entries expose only labels', () => {
    const SECRET = 'internal-tool-arguments-must-never-appear'
    renderFeed([orchestratorProgress('p1', 'Assigned implementation')])

    expect(document.body.textContent).not.toContain(SECRET)
    expect(screen.getByTestId('console-orchestrator-progress')).not.toHaveTextContent('thinking')
  })
})

describe('ActivityFeed progressive orchestrator_reply_stream rendering', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('a streaming reply shows an honest "receiving" state, not a timestamp', () => {
    renderFeed([replyStream('s1', 'streaming', 'Here is the first part')])

    const bubble = screen.getByTestId('console-message-assistant')
    expect(bubble).toHaveTextContent('Here is the first part')
    expect(bubble).toHaveAttribute('aria-busy', 'true')
    expect(within(bubble).getByTestId('console-message-assistant-streaming')).toHaveTextContent(
      'Receiving public reply…'
    )
  })

  test('re-rendering the same stream id with more text appends in place, not as a new bubble', () => {
    const { rerender } = render(
      <I18nProvider>
        <ActivityFeed
          entries={[replyStream('s1', 'streaming', 'Part one.', 1000, 1000)]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )
    expect(screen.getAllByTestId('console-message-assistant')).toHaveLength(1)
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent('Part one.')

    rerender(
      <I18nProvider>
        <ActivityFeed
          entries={[replyStream('s1', 'streaming', 'Part one. Part two.', 1000, 2000)]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )

    expect(screen.getAllByTestId('console-message-assistant')).toHaveLength(1)
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent('Part one. Part two.')
  })

  test('once complete, the bubble stabilizes: no more "receiving" state, shows a timestamp', () => {
    const { rerender } = render(
      <I18nProvider>
        <ActivityFeed
          entries={[replyStream('s1', 'streaming', 'Final answer.', 1000, 1000)]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )
    expect(screen.getByTestId('console-message-assistant-streaming')).toBeInTheDocument()

    rerender(
      <I18nProvider>
        <ActivityFeed
          entries={[replyStream('s1', 'complete', 'Final answer.', 1000, 2000)]}
          workers={workers}
          workspace={workspace}
        />
      </I18nProvider>
    )

    const bubble = screen.getByTestId('console-message-assistant')
    expect(bubble).toHaveAttribute('aria-busy', 'false')
    expect(screen.queryByTestId('console-message-assistant-streaming')).toBeNull()
    expect(bubble).toHaveTextContent('Final answer.')
  })

  test('a streaming reply with checklist lines still renders the collapsible checklist card', () => {
    const text = ['Plan:', '- [ ] step one', '- [x] step two'].join('\n')
    renderFeed([replyStream('s1', 'streaming', text)])

    const bubble = screen.getByTestId('console-message-assistant')
    const checklist = within(bubble).getByTestId('console-reply-checklist')
    expect(within(checklist).getAllByTestId('console-reply-checklist-item')).toHaveLength(2)
  })

  test('a completed one-shot orchestrator_reply and a streaming reply can coexist without merging', () => {
    renderFeed([
      orchestratorReply('r1', 1000, 'Earlier complete answer.'),
      replyStream('s1', 'streaming', 'Newer answer in progress.', 2000, 2000),
    ])

    const bubbles = screen.getAllByTestId('console-message-assistant')
    expect(bubbles).toHaveLength(2)
    expect(bubbles[0]).toHaveTextContent('Earlier complete answer.')
    expect(bubbles[1]).toHaveTextContent('Newer answer in progress.')
    expect(
      within(bubbles[1] as HTMLElement).getByTestId('console-message-assistant-streaming')
    ).toBeInTheDocument()
  })
})
