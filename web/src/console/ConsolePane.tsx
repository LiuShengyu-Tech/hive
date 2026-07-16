import { Terminal } from 'lucide-react'
import { useState } from 'react'

import type { TeamListItem, WorkspaceSummary } from '../../../src/shared/types.js'
import { sendUserInput } from '../api.js'
import { useI18n } from '../i18n.js'
import { parseTaskMarkdown } from '../tasks/task-markdown.js'
import { useTasksFile } from '../tasks/useTasksFile.js'
import { ActivityFeed } from './ActivityFeed.js'
import { AgentStatusList } from './AgentStatusList.js'
import { useChatActivity } from './useChatActivity.js'

type ConsolePaneProps = {
  onOpenDiagnostics: () => void
  workers: TeamListItem[]
  workspace: WorkspaceSummary
}

export const ConsolePane = ({ onOpenDiagnostics, workers, workspace }: ConsolePaneProps) => {
  const { t } = useI18n()
  const { entries, error } = useChatActivity(workspace.id)
  const tasksFile = useTasksFile(workspace.id)
  const openTaskCount = parseTaskMarkdown(tasksFile.content).filter((task) => !task.checked).length
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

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
      className="flex min-h-0 min-w-0 flex-1"
      style={{ background: 'var(--bg-2)' }}
      data-testid="console-pane"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-d px-4 py-2.5">
          <div className="text-sm font-medium text-pri">{t('console.title')}</div>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-md border border-d px-2.5 py-1 text-xs text-sec hover:border-b1 hover:text-pri"
            onClick={onOpenDiagnostics}
            data-testid="console-open-diagnostics"
          >
            <Terminal size={13} aria-hidden />
            {t('console.openDiagnostics')}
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
        <div className="flex items-end gap-2 border-t border-d px-4 py-3">
          <textarea
            className="min-h-[38px] flex-1 resize-none rounded-md border border-d bg-1 px-3 py-2 text-sm text-pri outline-none focus:border-b1"
            aria-label={t('console.inputPlaceholder')}
            placeholder={t('console.inputPlaceholder')}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                handleSend()
              }
            }}
            data-testid="console-input"
          />
          <button
            type="button"
            className="rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50"
            style={{ background: 'var(--accent)', color: 'var(--text-inverted)' }}
            disabled={!draft.trim() || sending}
            onClick={handleSend}
            data-testid="console-send"
          >
            {t('console.send')}
          </button>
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
      <AgentStatusList openTaskCount={openTaskCount} workers={workers} />
    </div>
  )
}
