// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { WorkspaceSummary } from '../../src/shared/types.js'
import type { ChatActivityEntry } from '../../web/src/api.js'
import { ActivityFeed } from '../../web/src/console/ActivityFeed.js'
import { I18nProvider } from '../../web/src/i18n.js'

const workspace: WorkspaceSummary = {
  id: 'ws-1',
  name: 'Alpha',
  path: '/tmp/alpha',
}

const userInput = (id: string, createdAt: number, text: string): ChatActivityEntry => ({
  kind: 'user_input',
  id,
  createdAt,
  fromAgentId: null,
  text,
  toAgentId: `${workspace.id}:orchestrator`,
})

const renderFeed = (entries: ChatActivityEntry[]) =>
  render(
    <I18nProvider>
      <ActivityFeed entries={entries} workers={[]} workspace={workspace} />
    </I18nProvider>
  )

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

describe('ActivityFeed auto-scroll', () => {
  // jsdom does not implement scrollIntoView; stub it per test so production
  // code (which guards with `?.scrollIntoView?.()`) stays safe either way.
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  test('scrolls the bottom sentinel into view on initial render with entries', () => {
    renderFeed([userInput('msg:1', 1000, 'hello')])
    const sentinel = screen.getByTestId('console-feed-bottom-sentinel')
    expect(sentinel.scrollIntoView).toHaveBeenCalledWith({ block: 'end' })
  })

  test('scrolls again when a new entry is appended', () => {
    const { rerender } = renderFeed([userInput('msg:1', 1000, 'hello')])
    const sentinel = screen.getByTestId('console-feed-bottom-sentinel')
    const callsBefore = (sentinel.scrollIntoView as ReturnType<typeof vi.fn>).mock.calls.length

    rerender(
      <I18nProvider>
        <ActivityFeed
          entries={[userInput('msg:1', 1000, 'hello'), userInput('msg:2', 2000, 'world')]}
          workers={[]}
          workspace={workspace}
        />
      </I18nProvider>
    )

    expect((sentinel.scrollIntoView as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(
      callsBefore
    )
  })

  test('does not throw when scrollIntoView is unavailable', () => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    expect(() => renderFeed([userInput('msg:1', 1000, 'hello')])).not.toThrow()
  })
})
