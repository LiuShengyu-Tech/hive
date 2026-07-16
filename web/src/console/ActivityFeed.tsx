import { useEffect, useRef } from 'react'

import type { TeamListItem, WorkspaceSummary } from '../../../src/shared/types.js'
import type { ChatActivityDispatchState, ChatActivityEntry } from '../api.js'
import { useI18n } from '../i18n.js'
import { resolveAgentName } from './agent-name.js'

const dispatchPillTone: Record<ChatActivityDispatchState, string> = {
  queued: 'pill--neutral',
  submitted: 'pill--orange',
  reported: 'pill--green',
  cancelled: 'pill--red',
}

const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

type ActivityFeedProps = {
  entries: ChatActivityEntry[]
  workers: TeamListItem[]
  workspace: WorkspaceSummary
}

export const ActivityFeed = ({ entries, workers, workspace }: ActivityFeedProps) => {
  const { t } = useI18n()
  const orchestratorLabel = t('console.orchestrator')
  const userLabel = t('console.you')
  const nameFor = (agentId: string | null) =>
    resolveAgentName(agentId, workspace, workers, orchestratorLabel, userLabel)
  const dispatchStateLabel = (state: ChatActivityDispatchState) =>
    t(`console.dispatchState.${state}`)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  // v1: always snap to the newest event on any change. No "user is reading
  // older messages, don't yank them down" tracking yet — entries.length is a
  // simple, sufficient trigger for the common case of a live-following user.
  // biome-ignore lint/correctness/useExhaustiveDependencies: entries.length is the intentional re-scroll trigger
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [entries.length])

  if (entries.length === 0) {
    return (
      <div
        className="flex flex-1 items-center justify-center text-sm text-ter"
        data-testid="console-feed-empty"
      >
        {t('console.emptyFeed')}
      </div>
    )
  }

  return (
    <div
      className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-3"
      data-testid="console-feed"
    >
      {entries.map((entry) => {
        if (entry.kind === 'user_input') {
          return (
            <div
              key={entry.id}
              className="ml-auto max-w-[75%] rounded-lg px-3 py-2 text-sm"
              style={{ background: 'var(--accent)', color: 'var(--text-inverted)' }}
              data-testid="console-message-user"
            >
              <div className="whitespace-pre-wrap break-words">{entry.text}</div>
              <div className="mt-1 text-right text-[10px] opacity-70">
                {formatTime(entry.createdAt)}
              </div>
            </div>
          )
        }

        if (entry.kind === 'agent_status') {
          return (
            <div
              key={entry.id}
              className="card flex items-center gap-2 self-start px-3 py-1.5 text-xs text-sec"
              data-testid="console-event-status"
            >
              <span className="pill pill--neutral">{t('console.eventStatus')}</span>
              <span className="text-pri">{nameFor(entry.fromAgentId)}</span>
              <span className="text-ter">{formatTime(entry.createdAt)}</span>
            </div>
          )
        }

        return (
          <div
            key={entry.id}
            className="card flex flex-wrap items-center gap-2 self-start px-3 py-1.5 text-xs text-sec"
            data-testid="console-event-dispatch"
          >
            <span className={`pill ${dispatchPillTone[entry.state]}`}>
              {dispatchStateLabel(entry.state)}
            </span>
            <span className="text-pri">{nameFor(entry.fromAgentId)}</span>
            <span className="text-ter" aria-hidden>
              →
            </span>
            <span className="text-pri">{nameFor(entry.toAgentId)}</span>
            <span className="text-ter">{formatTime(entry.updatedAt)}</span>
          </div>
        )
      })}
      <div ref={bottomRef} data-testid="console-feed-bottom-sentinel" />
    </div>
  )
}
