import { Square, SquareCheck } from 'lucide-react'

import { useI18n } from '../i18n.js'
import type { ChecklistItem } from './reply-checklist.js'

type ChecklistCardProps = {
  items: ChecklistItem[]
}

/**
 * Collapsible sub-card for a Markdown checklist extracted from an
 * Orchestrator reply's already-public text. Renders from the parsed
 * `{checked, label}` pairs only — plain React text nodes, no HTML/Markdown
 * renderer, nothing beyond what `parseReplyBlocks` already validated as a
 * checklist line.
 */
export const ChecklistCard = ({ items }: ChecklistCardProps) => {
  const { t } = useI18n()
  const checkedCount = items.filter((item) => item.checked).length

  return (
    <details
      className="rounded-md border px-2.5 py-1.5"
      style={{ borderColor: 'var(--border)', background: 'var(--bg-1)' }}
      open
      data-testid="console-reply-checklist"
    >
      <summary
        className="cursor-pointer text-xs font-medium text-sec"
        data-testid="console-reply-checklist-toggle"
      >
        {t('console.checklist.title', { done: checkedCount, total: items.length })}
      </summary>
      <ul className="mt-1.5 flex flex-col gap-1">
        {items.map((item, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: checklist lines have no stable id; list is rebuilt from one immutable reply and never reordered
            key={index}
            className="flex items-start gap-1.5 text-sm text-pri"
            data-testid="console-reply-checklist-item"
            data-checked={item.checked}
          >
            {item.checked ? (
              <SquareCheck size={14} aria-hidden className="mt-0.5 shrink-0 text-sec" />
            ) : (
              <Square size={14} aria-hidden className="mt-0.5 shrink-0 text-ter" />
            )}
            <span
              className="whitespace-pre-wrap break-words"
              style={item.checked ? { color: 'var(--text-tertiary)' } : undefined}
            >
              {item.label}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
