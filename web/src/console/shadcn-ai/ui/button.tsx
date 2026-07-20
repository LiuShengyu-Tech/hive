import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '../../../lib/utils.js'

/**
 * Structural port of shadcn-io/ui/button.tsx — same cva variant/size
 * surface — remapped from shadcn's `bg-primary`/`bg-secondary`/`bg-accent`
 * CSS-variable theme (which Akkoord doesn't define) onto Akkoord's actual
 * `@theme` tokens (`bg-accent`, `text-text-primary`, `border-border`, ...).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium outline-none transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-accent text-text-inverted hover:bg-accent-hover',
        destructive: 'bg-status-red text-text-inverted hover:opacity-90',
        outline: 'border border-border bg-transparent text-text-primary hover:border-border-bright',
        secondary: 'bg-bg-3 text-text-primary hover:bg-charcoal-700',
        ghost: 'text-text-secondary hover:bg-bg-3 hover:text-text-primary',
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }

export const Button = ({ className, variant, size, asChild = false, ...props }: ButtonProps) => {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}
