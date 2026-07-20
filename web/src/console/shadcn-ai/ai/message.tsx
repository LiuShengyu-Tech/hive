import type { HTMLAttributes } from 'react'

import { cn } from '../../../lib/utils.js'

/**
 * Adapted port of shadcn-io/ai/message.tsx. The reference types `from` as
 * `UIMessage['role']` from the `ai` SDK — replaced with a local union since
 * this migration never imports the `ai` package. No avatar images: Akkoord
 * identifies speakers by name label, not portraits.
 */
export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: 'user' | 'assistant'
}

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      'group flex w-full items-start gap-2 py-1',
      from === 'user' ? 'is-user justify-end' : 'is-assistant',
      className
    )}
    {...props}
  />
)

export type MessageContentProps = HTMLAttributes<HTMLDivElement>

export const MessageContent = ({ children, className, ...props }: MessageContentProps) => (
  <div
    className={cn(
      'flex min-w-0 max-w-[75%] flex-col gap-2 overflow-hidden rounded-lg px-3 py-2 text-sm',
      'group-[.is-user]:bg-accent group-[.is-user]:text-text-inverted',
      'group-[.is-assistant]:card group-[.is-assistant]:text-text-primary',
      className
    )}
    {...props}
  >
    {children}
  </div>
)
