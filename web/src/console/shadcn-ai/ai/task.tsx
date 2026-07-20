import { ChevronDownIcon, ListChecksIcon } from 'lucide-react'
import type { ComponentProps } from 'react'

import { cn } from '../../../lib/utils.js'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible.js'

/**
 * Adapted port of shadcn-io/ai/task.tsx's collapsible step-list framework.
 * Used for the public checklist steps inside CoordinationProgress — never
 * for raw tool input/output, which stays out of this migration entirely.
 */
export type TaskItemProps = ComponentProps<'div'>

export const TaskItem = ({ children, className, ...props }: TaskItemProps) => (
  <div className={cn('text-sm text-text-secondary', className)} {...props}>
    {children}
  </div>
)

export type TaskProps = ComponentProps<typeof Collapsible>

export const Task = ({ defaultOpen = true, className, ...props }: TaskProps) => (
  <Collapsible className={cn('', className)} defaultOpen={defaultOpen} {...props} />
)

export type TaskTriggerProps = ComponentProps<typeof CollapsibleTrigger> & {
  title: string
}

export const TaskTrigger = ({ children, className, title, ...props }: TaskTriggerProps) => (
  <CollapsibleTrigger asChild className={cn('group', className)} {...props}>
    {children ?? (
      <div className="flex cursor-pointer items-center gap-2 text-text-secondary hover:text-text-primary">
        <ListChecksIcon className="size-4" />
        <p className="text-sm">{title}</p>
        <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" />
      </div>
    )}
  </CollapsibleTrigger>
)

export type TaskContentProps = ComponentProps<typeof CollapsibleContent>

export const TaskContent = ({ children, className, ...props }: TaskContentProps) => (
  <CollapsibleContent className={cn('text-text-primary outline-none', className)} {...props}>
    <div className="mt-3 space-y-2 border-border border-l-2 pl-4">{children}</div>
  </CollapsibleContent>
)
