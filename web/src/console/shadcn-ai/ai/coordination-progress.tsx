import { ChevronDownIcon, WorkflowIcon } from 'lucide-react'
import { type ComponentProps, createContext, useContext, useEffect, useState } from 'react'

import { cn } from '../../../lib/utils.js'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible.js'

/**
 * Renamed, security-scoped port of shadcn-io/ai/reasoning.tsx. The
 * reference shows an LLM's hidden chain-of-thought. Akkoord never has
 * access to that — the Orchestrator's real reasoning stays inside its own
 * PTY session — so this component is repurposed as "Coordination progress":
 * the same collapse/auto-open-while-active/auto-close-after-settle
 * animation framework, but the only content it may ever be given is public
 * dispatch status, public checklist items, and public replies. Callers must
 * never pass raw tool input/output, agent-to-agent report/status text,
 * artifacts, or PTY output into `CoordinationProgressContent`.
 *
 * `@radix-ui/react-use-controllable-state` (the reference's dependency for
 * open-state) is not added — this component doesn't need externally
 * controlled open state, so plain `useState` covers it.
 */
type CoordinationProgressContextValue = {
  isActive: boolean
  isOpen: boolean
  setIsOpen: (open: boolean) => void
}

const CoordinationProgressContext = createContext<CoordinationProgressContextValue | null>(null)

const useCoordinationProgress = () => {
  const context = useContext(CoordinationProgressContext)
  if (!context) {
    throw new Error('CoordinationProgress components must be used within CoordinationProgress')
  }
  return context
}

export type CoordinationProgressProps = ComponentProps<typeof Collapsible> & {
  isActive?: boolean
  defaultOpen?: boolean
}

const AUTO_CLOSE_DELAY_MS = 1000

export const CoordinationProgress = ({
  className,
  isActive = false,
  defaultOpen = false,
  children,
  ...props
}: CoordinationProgressProps) => {
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const [hasAutoClosed, setHasAutoClosed] = useState(false)

  // Auto-open while coordination is active, auto-close once (never fights a
  // manual re-open) shortly after it settles — mirrors the reference's
  // streaming-reasoning affordance without claiming to show live reasoning.
  useEffect(() => {
    if (isActive && !isOpen) {
      setIsOpen(true)
      return
    }
    if (!isActive && isOpen && !defaultOpen && !hasAutoClosed) {
      const timer = setTimeout(() => {
        setIsOpen(false)
        setHasAutoClosed(true)
      }, AUTO_CLOSE_DELAY_MS)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [isActive, isOpen, defaultOpen, hasAutoClosed])

  return (
    <CoordinationProgressContext.Provider value={{ isActive, isOpen, setIsOpen }}>
      <Collapsible className={cn('', className)} onOpenChange={setIsOpen} open={isOpen} {...props}>
        {children}
      </Collapsible>
    </CoordinationProgressContext.Provider>
  )
}

export type CoordinationProgressTriggerProps = ComponentProps<typeof CollapsibleTrigger> & {
  activeLabel: string
  idleLabel: string
}

export const CoordinationProgressTrigger = ({
  className,
  activeLabel,
  idleLabel,
  children,
  ...props
}: CoordinationProgressTriggerProps) => {
  const { isActive, isOpen } = useCoordinationProgress()

  return (
    <CollapsibleTrigger
      className={cn('flex items-center gap-2 text-sm text-text-secondary', className)}
      {...props}
    >
      {children ?? (
        <>
          <WorkflowIcon className="size-4" aria-hidden />
          <span>{isActive ? activeLabel : idleLabel}</span>
          <ChevronDownIcon
            className={cn(
              'size-4 text-text-tertiary transition-transform',
              isOpen ? 'rotate-180' : 'rotate-0'
            )}
            aria-hidden
          />
        </>
      )}
    </CollapsibleTrigger>
  )
}

export type CoordinationProgressContentProps = ComponentProps<typeof CollapsibleContent>

export const CoordinationProgressContent = ({
  className,
  children,
  ...props
}: CoordinationProgressContentProps) => (
  <CollapsibleContent
    className={cn('mt-2 flex flex-col gap-2 text-sm outline-none', className)}
    {...props}
  >
    {children}
  </CollapsibleContent>
)
