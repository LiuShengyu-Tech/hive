export interface ChecklistItem {
  checked: boolean
  label: string
}

export type ReplyBlock =
  | { type: 'text'; content: string }
  | { type: 'checklist'; items: ChecklistItem[] }

// `- [ ] label` / `- [x] label`, with `*` or `+` also accepted as the list
// marker (all three are valid GitHub-Flavored-Markdown bullet markers). This
// is a line-oriented regex match only — no HTML/Markdown rendering, no
// nested structure, nothing beyond "is this line a checklist item".
const CHECKLIST_LINE = /^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/

/**
 * Splits a plain-text Orchestrator reply into ordered text/checklist blocks.
 * Consecutive checklist lines group into one block so the UI can render them
 * as a single collapsible sub-card; everything else stays as plain text,
 * rendered verbatim (React text nodes only — never `dangerouslySetInnerHTML`).
 */
export const parseReplyBlocks = (text: string): ReplyBlock[] => {
  const lines = text.split('\n')
  const blocks: ReplyBlock[] = []
  let textBuffer: string[] = []
  let checklistBuffer: ChecklistItem[] = []

  const flushText = () => {
    if (textBuffer.length === 0) return
    const content = textBuffer.join('\n').trim()
    if (content) blocks.push({ type: 'text', content })
    textBuffer = []
  }
  const flushChecklist = () => {
    if (checklistBuffer.length === 0) return
    blocks.push({ type: 'checklist', items: checklistBuffer })
    checklistBuffer = []
  }

  for (const line of lines) {
    const match = CHECKLIST_LINE.exec(line)
    if (match) {
      flushText()
      const [, mark, label] = match
      checklistBuffer.push({ checked: mark?.toLowerCase() === 'x', label: (label ?? '').trim() })
    } else {
      flushChecklist()
      textBuffer.push(line)
    }
  }
  flushChecklist()
  flushText()

  return blocks
}
