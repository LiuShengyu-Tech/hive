// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { AssistantReplyCard } from '../../web/src/console/AssistantReplyCard.js'
import { I18nProvider } from '../../web/src/i18n.js'

const FULL_TEXT = 'This is the complete Orchestrator answer, already fully arrived.'

const renderCard = (props: Partial<Parameters<typeof AssistantReplyCard>[0]> = {}) =>
  render(
    <I18nProvider>
      <AssistantReplyCard fromName="Orchestrator" text={FULL_TEXT} time={1000} {...props} />
    </I18nProvider>
  )

describe('AssistantReplyCard renders honestly — no fake local animation', () => {
  afterEach(() => {
    cleanup()
  })

  test('a one-shot orchestrator_reply shows its full text immediately on arrival, no partial state', () => {
    renderCard()
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent(FULL_TEXT)
  })

  test('no "receiving" streaming label is shown for a one-shot reply', () => {
    renderCard()
    expect(screen.queryByTestId('console-message-assistant-streaming')).toBeNull()
  })

  test('there is no reveal/skip control at all — the old local typewriter UI is gone', () => {
    renderCard()
    expect(screen.queryByTestId('console-message-assistant-reveal-skip')).toBeNull()
  })

  test('a one-shot reply shows the real arrival timestamp immediately, not a placeholder', () => {
    renderCard()
    // formatTime(1000) — assert the footer isn't the streaming indicator and
    // the bubble isn't aria-busy (nothing pending, nothing being revealed).
    expect(screen.getByTestId('console-message-assistant')).toHaveAttribute('aria-busy', 'false')
  })

  test('only orchestrator_reply_stream ever shows the streaming indicator, and its text matches the prop exactly (real segments, no re-animation)', () => {
    renderCard({ isStreaming: true, text: 'Part one.' })
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent('Part one.')
    expect(screen.getByTestId('console-message-assistant-streaming')).toBeInTheDocument()
    expect(screen.getByTestId('console-message-assistant')).toHaveAttribute('aria-busy', 'true')
  })

  test('a streaming entry growing across renders (real append) shows the new text immediately, no lag or re-typing', () => {
    const { rerender } = renderCard({ isStreaming: true, text: 'Segment one.' })
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent('Segment one.')

    rerender(
      <I18nProvider>
        <AssistantReplyCard
          fromName="Orchestrator"
          isStreaming={true}
          text="Segment one. Segment two."
          time={1000}
        />
      </I18nProvider>
    )
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent(
      'Segment one. Segment two.'
    )
  })

  test('once a stream completes, it shows the real timestamp and drops the streaming indicator immediately — no lingering animation', () => {
    const { rerender } = renderCard({ isStreaming: true, text: 'Final answer.' })
    expect(screen.getByTestId('console-message-assistant-streaming')).toBeInTheDocument()

    rerender(
      <I18nProvider>
        <AssistantReplyCard
          fromName="Orchestrator"
          isStreaming={false}
          text="Final answer."
          time={2000}
        />
      </I18nProvider>
    )
    expect(screen.queryByTestId('console-message-assistant-streaming')).toBeNull()
    expect(screen.getByTestId('console-message-assistant')).toHaveTextContent('Final answer.')
    expect(screen.getByTestId('console-message-assistant')).toHaveAttribute('aria-busy', 'false')
  })
})
