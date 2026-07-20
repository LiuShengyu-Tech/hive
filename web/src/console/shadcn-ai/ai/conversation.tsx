import { ArrowDownIcon } from 'lucide-react'
import {
  createContext,
  type HTMLAttributes,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'

import { cn } from '../../../lib/utils.js'
import { prefersReducedMotion } from '../../prefers-reduced-motion.js'

/**
 * Adapted port of shadcn-io/ai/conversation.tsx: same "log container that
 * stays pinned to the newest entry, with a floating scroll-to-bottom button
 * when the user has scrolled up" interaction the reference gets from
 * `use-stick-to-bottom`. Reimplemented on plain scroll-position tracking —
 * `use-stick-to-bottom` isn't a Radix package and Akkoord's existing
 * ActivityFeed already proved this simpler pattern is enough — so no new
 * non-Radix dependency is added.
 *
 * Auto-follow is driven by a `ResizeObserver` on the content wrapper, not by
 * entry count: an in-place text update (streaming segments, progressive
 * reveal ticks, a checklist expanding) grows the wrapper's height without
 * changing its child count, and must still pull the view down when the user
 * is already near the bottom. Growth events are coalesced to one
 * `requestAnimationFrame` per frame so rapid updates (character-by-character
 * reveal, streaming segments) never force layout more than once per frame.
 */

const NEAR_BOTTOM_PX = 32

type ConversationContextValue = {
  isAtBottom: boolean
  isAtBottomRef: { current: boolean }
  scrollToBottom: (behavior?: ScrollBehavior) => void
}

const ConversationContext = createContext<ConversationContextValue | null>(null)

const useConversation = () => {
  const context = useContext(ConversationContext)
  if (!context) throw new Error('Conversation components must be used within Conversation')
  return context
}

export type ConversationProps = HTMLAttributes<HTMLDivElement>

export const Conversation = ({ className, children, ...props }: ConversationProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)
  const isAtBottomRef = useRef(true)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = containerRef.current
    if (!el) return
    // A reduced-motion preference disables the animated jump, not the
    // scroll itself — the destination must still be correct.
    const effectiveBehavior = behavior === 'smooth' && prefersReducedMotion() ? 'auto' : behavior
    // jsdom (used by the test suite) doesn't implement scrollTo — guard the
    // same way ActivityFeed's existing sentinel-based scroll already did.
    el.scrollTo?.({ top: el.scrollHeight, behavior: effectiveBehavior })
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleScroll = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      const atBottom = distanceFromBottom <= NEAR_BOTTOM_PX
      isAtBottomRef.current = atBottom
      setIsAtBottom(atBottom)
    }
    handleScroll()
    el.addEventListener('scroll', handleScroll, { passive: true })
    return () => el.removeEventListener('scroll', handleScroll)
  }, [])

  return (
    <ConversationContext.Provider value={{ isAtBottom, isAtBottomRef, scrollToBottom }}>
      <div
        ref={containerRef}
        role="log"
        className={cn('relative flex-1 overflow-y-auto', className)}
        data-testid="console-conversation"
        {...props}
      >
        {children}
      </div>
    </ConversationContext.Provider>
  )
}

export type ConversationContentProps = HTMLAttributes<HTMLDivElement>

export const ConversationContent = ({
  className,
  children,
  ...props
}: ConversationContentProps) => {
  const { isAtBottomRef, scrollToBottom } = useConversation()
  const contentRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = contentRef.current
    if (!el || typeof ResizeObserver === 'undefined') return

    let rafId: number | null = null
    const observer = new ResizeObserver(() => {
      // Coalesce bursts of growth (streaming segments, per-tick reveal)
      // into a single follow-scroll per animation frame.
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        if (isAtBottomRef.current) scrollToBottom('auto')
      })
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [isAtBottomRef, scrollToBottom])

  return (
    <div ref={contentRef} className={cn('flex flex-col gap-2 px-4 py-3', className)} {...props}>
      {children}
    </div>
  )
}

export type ConversationScrollButtonProps = HTMLAttributes<HTMLButtonElement>

export const ConversationScrollButton = ({
  className,
  ...props
}: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useConversation()
  if (isAtBottom) return null

  return (
    <button
      type="button"
      className={cn(
        'absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-border bg-bg-2 p-2 text-text-secondary shadow-card hover:text-text-primary',
        className
      )}
      onClick={() => scrollToBottom('smooth')}
      data-testid="console-conversation-scroll-button"
      {...props}
    >
      <ArrowDownIcon size={14} aria-hidden />
    </button>
  )
}
