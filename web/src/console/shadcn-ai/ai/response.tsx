import DOMPurify from 'isomorphic-dompurify'
import { marked } from 'marked'
import { type HTMLAttributes, memo, useMemo } from 'react'

import { cn } from '../../../lib/utils.js'

/**
 * Adapted port of shadcn-io/ai/response.tsx. The reference renders through
 * react-markdown + remark-gfm/remark-math + rehype-katex + harden-react-markdown
 * — a five-package stack this migration deliberately avoids pulling in, since
 * Akkoord already has a proven safe markdown pipeline (marked + DOMPurify,
 * see MarketplaceAgentPreview.tsx) and chat replies need neither math nor
 * citation rendering. The `parseIncompleteMarkdown` streaming-safety helper
 * is preserved verbatim: it's the part of this file with real behavioral
 * value for a still-arriving segmented reply.
 */
export function parseIncompleteMarkdown(text: string): string {
  if (!text) return text

  let result = text

  const linkImagePattern = /(!?\[)([^\]]*?)$/
  const linkMatch = result.match(linkImagePattern)
  if (linkMatch) {
    const startIndex = result.lastIndexOf(linkMatch[1])
    result = result.substring(0, startIndex)
  }

  const boldPattern = /(\*\*)([^*]*?)$/
  if (boldPattern.test(result) && (result.match(/\*\*/g) || []).length % 2 === 1) {
    result = `${result}**`
  }

  const italicPattern = /(__)([^_]*?)$/
  if (italicPattern.test(result) && (result.match(/__/g) || []).length % 2 === 1) {
    result = `${result}__`
  }

  const inlineCodePattern = /(`)([^`]*?)$/
  if (inlineCodePattern.test(result)) {
    const allTripleBackticks = (result.match(/```/g) || []).length
    const insideIncompleteCodeBlock = allTripleBackticks % 2 === 1
    if (!insideIncompleteCodeBlock) {
      let singleBacktickCount = 0
      for (let i = 0; i < result.length; i++) {
        if (result[i] !== '`') continue
        const isTriple =
          result.substring(i, i + 3) === '```' ||
          (i > 0 && result.substring(i - 1, i + 2) === '```') ||
          (i > 1 && result.substring(i - 2, i + 1) === '```')
        if (!isTriple) singleBacktickCount++
      }
      if (singleBacktickCount % 2 === 1) result = `${result}\``
    }
  }

  const strikethroughPattern = /(~~)([^~]*?)$/
  if (strikethroughPattern.test(result) && (result.match(/~~/g) || []).length % 2 === 1) {
    result = `${result}~~`
  }

  return result
}

marked.setOptions({ breaks: true, gfm: true })

const renderMarkdownToSafeHtml = (body: string): string => {
  const rawHtml = marked.parse(body, { async: false })
  if (typeof rawHtml !== 'string') {
    throw new Error('marked.parse returned a non-string with async:false')
  }
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ALLOWED_ATTR: ['href', 'name', 'target', 'rel', 'title', 'class', 'id'],
  })
}

export type ResponseProps = HTMLAttributes<HTMLDivElement> & {
  children: string
  parseIncompleteMarkdown?: boolean
}

export const Response = memo(
  ({
    className,
    children,
    parseIncompleteMarkdown: shouldParseIncompleteMarkdown = true,
    ...props
  }: ResponseProps) => {
    const html = useMemo(() => {
      const source = shouldParseIncompleteMarkdown ? parseIncompleteMarkdown(children) : children
      return renderMarkdownToSafeHtml(source)
    }, [children, shouldParseIncompleteMarkdown])

    return (
      <div
        className={cn('marketplace-prose size-full', className)}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: marked output sanitized via DOMPurify with restricted attribute allowlist, mirrors MarketplaceAgentPreview.tsx
        dangerouslySetInnerHTML={{ __html: html }}
        {...props}
      />
    )
  },
  (prevProps, nextProps) => prevProps.children === nextProps.children
)

Response.displayName = 'Response'
