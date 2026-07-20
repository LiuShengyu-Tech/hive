import type { ChatActivityEntry } from '../api.js'
import { useI18n } from '../i18n.js'
import {
  CoordinationProgress,
  CoordinationProgressContent,
  CoordinationProgressTrigger,
} from './shadcn-ai/ai/coordination-progress.js'
import { Task, TaskContent, TaskItem } from './shadcn-ai/ai/task.js'

export type OrchestratorProgressEntry = Extract<
  ChatActivityEntry,
  { kind: 'orchestrator_progress' }
>

const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/**
 * Consecutive equal labels describe one visible public milestone, even when
 * the transport sends an update as a fresh record. Keep the newest time so
 * the timeline stays quiet without obscuring when it last changed.
 */
export const mergeAdjacentProgress = (entries: OrchestratorProgressEntry[]) =>
  entries.reduce<OrchestratorProgressEntry[]>((merged, entry) => {
    const previous = merged.at(-1)
    if (previous?.label === entry.label) {
      previous.updatedAt = Math.max(previous.updatedAt, entry.updatedAt)
      return merged
    }
    merged.push({ ...entry })
    return merged
  }, [])

type OrchestratorProgressCardProps = {
  entries: OrchestratorProgressEntry[]
}

/** Renders only the server's public label and timestamp. */
export const OrchestratorProgressCard = ({ entries }: OrchestratorProgressCardProps) => {
  const { t } = useI18n()
  const milestones = mergeAdjacentProgress(entries)
  if (milestones.length === 0) return null

  return (
    <CoordinationProgress
      className="card mr-auto max-w-[75%] rounded-lg px-3 py-2"
      data-testid="console-orchestrator-progress"
      defaultOpen
    >
      <CoordinationProgressTrigger
        activeLabel={t('console.publicProgress')}
        idleLabel={t('console.publicProgress')}
      />
      <CoordinationProgressContent>
        <Task defaultOpen>
          <TaskContent>
            {milestones.map((entry) => (
              <TaskItem
                className="flex items-baseline justify-between gap-3"
                data-testid="console-orchestrator-progress-item"
                key={entry.id}
              >
                <span className="break-words">{entry.label}</span>
                <time className="shrink-0 text-[10px] text-ter">{formatTime(entry.updatedAt)}</time>
              </TaskItem>
            ))}
          </TaskContent>
        </Task>
      </CoordinationProgressContent>
    </CoordinationProgress>
  )
}
