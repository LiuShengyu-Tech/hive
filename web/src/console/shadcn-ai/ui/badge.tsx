import { cva, type VariantProps } from 'class-variance-authority'
import type { HTMLAttributes } from 'react'

import { cn } from '../../../lib/utils.js'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-accent text-text-inverted',
        secondary: 'border-transparent bg-bg-3 text-text-secondary',
        destructive: 'border-transparent bg-status-red text-text-inverted',
        outline: 'border-border text-text-primary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export type BadgeProps = HTMLAttributes<HTMLDivElement> & VariantProps<typeof badgeVariants>

export const Badge = ({ className, variant, ...props }: BadgeProps) => (
  <div className={cn(badgeVariants({ variant }), className)} {...props} />
)
