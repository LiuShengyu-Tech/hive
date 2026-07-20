import type { ComponentProps } from 'react'

import { cn } from '../../../lib/utils.js'

export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
  <textarea
    data-slot="textarea"
    className={cn(
      'flex min-h-16 w-full rounded-md border border-border bg-transparent px-3 py-2 text-text-primary text-sm shadow-xs outline-none transition-[color,box-shadow] placeholder:text-text-tertiary focus-visible:border-border-bright disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  />
)
