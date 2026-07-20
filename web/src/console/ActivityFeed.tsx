import type { TeamListItem, WorkspaceSummary } from '../../../src/shared/types.js'
import type { ChatActivityEntry } from '../api.js'
import { useI18n } from '../i18n.js'
import { AssistantReplyCard } from './AssistantReplyCard.js'
import { resolveAgentName } from './agent-name.js'
import { CoordinatingIndicator } from './CoordinatingIndicator.js'
import { deriveCoordinatingStatus } from './coordinating-status.js'
import { DispatchEventCard } from './DispatchEventCard.js'
import {
  OrchestratorProgressCard,
  type OrchestratorProgressEntry,
} from './OrchestratorProgressCard.js'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from './shadcn-ai/ai/conversation.js'
import { Message, MessageContent } from './shadcn-ai/ai/message.js'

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
  const coordinatingStatus = deriveCoordinatingStatus(entries)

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
    <Conversation data-testid="console-feed">
      <ConversationContent>
        {entries.map((entry, index) => {
          if (entry.kind === 'user_input') {
            return (
              <Message from="user" key={entry.id}>
                <MessageContent data-testid="console-message-user">
                  <div className="whitespace-pre-wrap break-words">{entry.text}</div>
                  <div className="mt-1 text-right text-[10px] opacity-70">
                    {formatTime(entry.createdAt)}
                  </div>
                </MessageContent>
              </Message>
            )
          }

          if (entry.kind === 'orchestrator_reply') {
            return (
              <AssistantReplyCard
                key={entry.id}
                fromName={nameFor(entry.fromAgentId)}
                text={entry.text}
                time={entry.createdAt}
              />
            )
          }

          if (entry.kind === 'orchestrator_reply_stream') {
            return (
              <AssistantReplyCard
                key={entry.id}
                fromName={nameFor(entry.fromAgentId)}
                isStreaming={entry.state === 'streaming'}
                text={entry.text}
                time={entry.createdAt}
              />
            )
          }

          if (entry.kind === 'orchestrator_progress') {
            // Render each adjacent run as one compact public timeline. A
            // same-id transport update is already replaced by useChatActivity;
            // this additionally prevents repeated adjacent labels from
            // visually flooding the conversation.
            if (entries[index - 1]?.kind === 'orchestrator_progress') return null
            const runEnd = entries.findIndex(
              (candidate, candidateIndex) =>
                candidateIndex > index && candidate.kind !== 'orchestrator_progress'
            )
            const run = entries
              .slice(index, runEnd === -1 ? undefined : runEnd)
              .filter(
                (candidate): candidate is OrchestratorProgressEntry =>
                  candidate.kind === 'orchestrator_progress'
              )
            return <OrchestratorProgressCard entries={run} key={entry.id} />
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
            <DispatchEventCard
              key={entry.id}
              fromName={nameFor(entry.fromAgentId)}
              state={entry.state}
              toName={nameFor(entry.toAgentId)}
              updatedAt={entry.updatedAt}
            />
          )
        })}
        <CoordinatingIndicator status={coordinatingStatus} />
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  )
}
