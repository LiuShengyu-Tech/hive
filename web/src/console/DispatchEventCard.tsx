import { ArrowRightCircle, CheckCircle2, Clock, XCircle } from 'lucide-react'
import type { ComponentType } from 'react'

import type { ChatActivityDispatchState } from '../api.js'
import { useI18n } from '../i18n.js'

const dispatchPillTone: Record<ChatActivityDispatchState, string> = {
  queued: 'pill--neutral',
  submitted: 'pill--orange',
  reported: 'pill--green',
  cancelled: 'pill--red',
}

const dispatchStateIcon: Record<ChatActivityDispatchState, ComponentType<{ size?: number }>> = {
  queued: Clock,
  submitted: ArrowRightCircle,
  reported: CheckCircle2,
  cancelled: XCircle,
}

const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

type DispatchEventCardProps = {
  fromName: string
  state: ChatActivityDispatchState
  toName: string
  updatedAt: number
}

/**
 * Compact coordination-event card for a dispatch lifecycle change. Only
 * from/to agent display names, the lifecycle state, and a timestamp — the
 * caller only ever has these four fields (`ChatActivityEntry`'s `dispatch`
 * variant carries no text/task_preview at all), so there is nothing here
 * that could leak dispatch instruction bodies even by accident.
 */
export const DispatchEventCard = ({
  fromName,
  state,
  toName,
  updatedAt,
}: DispatchEventCardProps) => {
  const { t } = useI18n()
  const Icon = dispatchStateIcon[state]
  return (
    <div
      className="card flex flex-wrap items-center gap-2 self-start px-3 py-1.5 text-xs text-sec"
      data-testid="console-event-dispatch"
    >
      <span
        className={`pill ${dispatchPillTone[state]} inline-flex items-center gap-1`}
        data-testid={`console-event-dispatch-state-${state}`}
      >
        <Icon size={11} aria-hidden />
        {t(`console.dispatchState.${state}`)}
      </span>
      <span className="text-pri">{fromName}</span>
      <span className="text-ter" aria-hidden>
        →
      </span>
      <span className="text-pri">{toName}</span>
      <span className="text-ter">{formatTime(updatedAt)}</span>
    </div>
  )
}
