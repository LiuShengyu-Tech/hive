import { LoaderCircle, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { TeamListItem, WorkspaceSummary } from '../../../src/shared/types.js'
import { sendUserInput } from '../api.js'
import { useI18n } from '../i18n.js'
import { ActivityFeed } from './ActivityFeed.js'
import {
  PromptInput,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from './shadcn-ai/ai/prompt-input.js'
import { useChatActivity } from './useChatActivity.js'

const COMPOSER_MIN_HEIGHT_PX = 38
const COMPOSER_MAX_HEIGHT_PX = 160

type ConsolePaneProps = {
  onOpenTerminal: () => void
  workers: TeamListItem[]
  workspace: WorkspaceSummary
}

/**
 * Central Chat stage: user/Orchestrator message feed + composer. Member
 * status and open tasks live in the right-hand WorkersPane, not here.
 */
export const ConsolePane = ({ onOpenTerminal, workers, workspace }: ConsolePaneProps) => {
  const { t } = useI18n()
  const { entries, error } = useChatActivity(workspace.id)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // Auto-grow up to a reasonable cap, then scroll internally — never lets a
  // long paste push the feed/composer split off-screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draft is the intentional re-measure trigger
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = `${COMPOSER_MIN_HEIGHT_PX}px`
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT_PX)}px`
  }, [draft])

  const handleSend = () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    setSendError(null)
    void sendUserInput(workspace.id, text)
      .then(() => setDraft(''))
      .catch((err) => setSendError(err instanceof Error ? err.message : String(err)))
      .finally(() => setSending(false))
  }

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      style={{ background: 'var(--bg-2)' }}
      data-testid="console-pane"
    >
      <div className="flex items-center justify-between border-b border-d px-4 py-2.5">
        <div className="text-sm font-medium text-pri">{t('console.title')}</div>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-md border border-d px-2.5 py-1 text-xs text-sec hover:border-b1 hover:text-pri"
          onClick={onOpenTerminal}
          aria-label={t('console.cmdButtonAria')}
          data-testid="console-open-terminal"
        >
          <Terminal size={13} aria-hidden />
          {t('console.cmdButton')}
        </button>
      </div>
      <ActivityFeed entries={entries} workers={workers} workspace={workspace} />
      {error ? (
        <div
          className="px-4 pb-1 text-xs"
          style={{ color: 'var(--status-red)' }}
          data-testid="console-feed-error"
        >
          {error}
        </div>
      ) : null}
      <div className="border-t border-d p-3">
        <PromptInput
          aria-busy={sending}
          data-testid="console-composer"
          onSubmit={(event) => {
            event.preventDefault()
            handleSend()
          }}
        >
          <PromptInputTextarea
            ref={textareaRef}
            aria-label={t('console.inputPlaceholder')}
            aria-busy={sending}
            placeholder={t('console.inputPlaceholder')}
            value={draft}
            disabled={sending}
            onChange={(event) => setDraft(event.target.value)}
            data-testid="console-input"
          />
          <PromptInputToolbar>
            <PromptInputTools />
            <PromptInputSubmit
              status={sending ? 'submitted' : 'idle'}
              disabled={!draft.trim() || sending}
              aria-busy={sending}
              data-testid="console-send"
            >
              {sending ? (
                <>
                  <LoaderCircle size={14} className="animate-spin" aria-hidden />
                  <span>{t('console.composerSending')}</span>
                </>
              ) : (
                t('console.send')
              )}
            </PromptInputSubmit>
          </PromptInputToolbar>
        </PromptInput>
      </div>
      {sendError ? (
        <div
          className="px-4 pb-3 text-xs"
          style={{ color: 'var(--status-red)' }}
          data-testid="console-send-error"
        >
          {sendError}
        </div>
      ) : null}
    </div>
  )
}
