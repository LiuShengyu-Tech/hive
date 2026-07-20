import { useI18n } from '../i18n.js'
import { ChecklistCard } from './ChecklistCard.js'
import { parseReplyBlocks } from './reply-checklist.js'
import { Response } from './shadcn-ai/ai/response.js'

const formatTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

type AssistantReplyCardProps = {
  fromName: string
  isStreaming?: boolean
  text: string
  time: number
}

/**
 * Shared card for a public Orchestrator reply, whether it arrived as one
 * complete `orchestrator_reply` message or as an in-progress
 * `orchestrator_reply_stream`. Checklist parsing/rendering is identical
 * either way; the only difference is the footer, which shows an honest
 * "still receiving" state instead of a timestamp while streaming.
 *
 * Neither path animates: a one-shot `orchestrator_reply` already arrived
 * complete and renders in full the instant it's received — no local
 * typewriter/reveal pacing, which would misrepresent already-static text as
 * still being produced. `orchestrator_reply_stream` shows the real
 * accumulated text as `team reply --append` segments actually land via
 * SQLite + WS; each render is exactly what has really arrived so far, never
 * a fabricated per-character animation on top of it.
 */
export const AssistantReplyCard = ({
  fromName,
  isStreaming = false,
  text,
  time,
}: AssistantReplyCardProps) => {
  const { t } = useI18n()
  const blocks = parseReplyBlocks(text)

  return (
    <div
      className="card mr-auto flex max-w-[75%] flex-col gap-2 rounded-lg px-3 py-2 text-sm text-pri"
      data-testid="console-message-assistant"
      aria-busy={isStreaming}
    >
      <div className="text-xs font-medium text-sec">{fromName}</div>
      {blocks.map((block, index) =>
        block.type === 'checklist' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: static per render, list is rebuilt from one immutable text snapshot
          <ChecklistCard key={index} items={block.items} />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: static per render, list is rebuilt from one immutable text snapshot
          <Response key={index}>{block.content}</Response>
        )
      )}
      {isStreaming ? (
        <div
          className="flex items-center gap-1.5 text-[10px] text-ter"
          data-testid="console-message-assistant-streaming"
        >
          <span className="chat-coordinating-dot" aria-hidden />
          {t('console.receivingReply')}
        </div>
      ) : (
        <div className="text-[10px] text-ter">{formatTime(time)}</div>
      )}
    </div>
  )
}
