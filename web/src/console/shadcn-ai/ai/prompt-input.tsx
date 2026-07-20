import { Loader2Icon, SendIcon, XIcon } from 'lucide-react'
import type { ComponentProps, HTMLAttributes, KeyboardEventHandler } from 'react'

import { cn } from '../../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Textarea } from '../ui/textarea.js'

/**
 * Adapted port of shadcn-io/ai/prompt-input.tsx's form/textarea/toolbar/
 * submit structure, built on the migrated `ui/button.tsx` + `ui/textarea.tsx`
 * (themselves ports, not reimplementations). The reference's model-select
 * toolbar pieces (`PromptInputModelSelect*`) are dropped entirely — Akkoord
 * has no model picker and the task explicitly excludes it.
 */
export type PromptInputProps = HTMLAttributes<HTMLFormElement>

export const PromptInput = ({ className, ...props }: PromptInputProps) => (
  <form
    className={cn(
      'w-full divide-y divide-border overflow-hidden rounded-xl border border-border bg-bg-1',
      className
    )}
    {...props}
  />
)

export type PromptInputTextareaProps = ComponentProps<typeof Textarea> & {
  minHeight?: number
  maxHeight?: number
}

export const PromptInputTextarea = ({
  onChange,
  className,
  placeholder,
  minHeight = 48,
  maxHeight = 164,
  onKeyDown,
  ...props
}: PromptInputTextareaProps) => {
  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = (event) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) return
    if (event.key !== 'Enter' || event.shiftKey) return
    // Submit on Enter (without Shift); Shift+Enter falls through to the
    // textarea's native newline insertion.
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <Textarea
      className={cn(
        'field-sizing-content max-h-[6lh] w-full resize-none rounded-none border-none bg-transparent p-3 shadow-none outline-none',
        className
      )}
      style={{ maxHeight, minHeight }}
      onChange={onChange}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      {...props}
    />
  )
}

export type PromptInputToolbarProps = HTMLAttributes<HTMLDivElement>

export const PromptInputToolbar = ({ className, ...props }: PromptInputToolbarProps) => (
  <div className={cn('flex items-center justify-between p-1.5', className)} {...props} />
)

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>

/** Reserved toolbar region for future affordances. Deliberately empty for
 * now — no attachments, no model picker. */
export const PromptInputTools = ({ className, ...props }: PromptInputToolsProps) => (
  <div className={cn('flex min-h-[24px] items-center gap-1', className)} {...props} />
)

export type PromptInputStatus = 'error' | 'idle' | 'submitted'

export type PromptInputSubmitProps = ComponentProps<typeof Button> & {
  status?: PromptInputStatus
}

export const PromptInputSubmit = ({
  className,
  variant = 'default',
  status = 'idle',
  children,
  ...props
}: PromptInputSubmitProps) => {
  let icon = <SendIcon className="size-4" aria-hidden />
  if (status === 'submitted') icon = <Loader2Icon className="size-4 animate-spin" aria-hidden />
  else if (status === 'error') icon = <XIcon className="size-4" aria-hidden />

  return (
    <Button
      className={cn('gap-1.5 rounded-lg', className)}
      type="submit"
      variant={variant}
      {...props}
    >
      {children ?? icon}
    </Button>
  )
}
