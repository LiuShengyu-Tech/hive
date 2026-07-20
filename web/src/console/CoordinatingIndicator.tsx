import { useI18n } from '../i18n.js'
import type { CoordinatingStatus } from './coordinating-status.js'

type CoordinatingIndicatorProps = {
  status: CoordinatingStatus
}

/**
 * Honest, low-key "something is in flight" row. `status` is derived purely
 * from already-visible dispatch/message state (see `coordinating-status.ts`)
 * — this component never fabricates reasoning, streaming, or hidden work.
 * The dot's shimmer respects `prefers-reduced-motion` via the
 * `.chat-coordinating-dot` rule in globals.css.
 */
export const CoordinatingIndicator = ({ status }: CoordinatingIndicatorProps) => {
  const { t } = useI18n()
  if (!status) return null

  return (
    <div
      className="card flex items-center gap-2 self-start px-3 py-1.5 text-xs text-sec"
      data-testid="console-coordinating-indicator"
      data-status={status}
      aria-live="polite"
    >
      <span className="chat-coordinating-dot" aria-hidden />
      {status === 'coordinating' ? t('console.coordinating') : t('console.awaitingUpdate')}
    </div>
  )
}
