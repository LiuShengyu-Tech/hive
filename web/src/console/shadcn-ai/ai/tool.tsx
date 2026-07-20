import { CheckCircleIcon, ChevronDownIcon, CircleIcon, ClockIcon, XCircleIcon } from 'lucide-react'
import type { ComponentProps } from 'react'

import { cn } from '../../../lib/utils.js'
import { Badge } from '../ui/badge.js'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible.js'

/**
 * Adapted port of shadcn-io/ai/tool.tsx's collapsible status-card frame.
 * The reference's `ToolInput`/`ToolOutput` — which dump raw JSON
 * parameters/results — are deliberately NOT ported: this migration's
 * mandate is a redacted dispatch/status card with no internal parameters,
 * so only the header (type label + state badge) and a generic content slot
 * for public-safe children survive. `ToolUIPart` (an `ai` SDK type) is
 * replaced with a local status union.
 */
export type ToolState = 'pending' | 'running' | 'completed' | 'error'

export type ToolProps = ComponentProps<typeof Collapsible>

export const Tool = ({ className, ...props }: ToolProps) => (
  <Collapsible
    className={cn('mb-2 w-full rounded-md border border-border', className)}
    {...props}
  />
)

export type ToolHeaderProps = {
  label: string
  state: ToolState
  className?: string
}

const statusBadge: Record<ToolState, { icon: JSX.Element; label: string }> = {
  pending: { icon: <CircleIcon className="size-3.5" />, label: 'Pending' },
  running: { icon: <ClockIcon className="size-3.5 animate-pulse" />, label: 'Running' },
  completed: {
    icon: <CheckCircleIcon className="size-3.5" style={{ color: 'var(--status-green)' }} />,
    label: 'Completed',
  },
  error: {
    icon: <XCircleIcon className="size-3.5" style={{ color: 'var(--status-red)' }} />,
    label: 'Error',
  },
}

export const ToolHeader = ({ className, label, state, ...props }: ToolHeaderProps) => {
  const badge = statusBadge[state]
  return (
    <CollapsibleTrigger
      className={cn('flex w-full items-center justify-between gap-4 p-3', className)}
      {...props}
    >
      <div className="flex items-center gap-2">
        <span className="font-medium text-sm text-text-primary">{label}</span>
        <Badge variant="secondary" className="rounded-full text-xs">
          {badge.icon}
          {badge.label}
        </Badge>
      </div>
      <ChevronDownIcon className="size-4 text-text-tertiary transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
  )
}

export type ToolContentProps = ComponentProps<typeof CollapsibleContent>

export const ToolContent = ({ className, ...props }: ToolContentProps) => (
  <CollapsibleContent className={cn('text-text-primary outline-none', className)} {...props} />
)
