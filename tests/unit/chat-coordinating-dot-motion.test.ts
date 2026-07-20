import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

const css = readFileSync(new URL('../../web/src/styles/globals.css', import.meta.url), 'utf8')

describe('.chat-coordinating-dot respects prefers-reduced-motion', () => {
  test('defines an animation by default', () => {
    const rule = css.match(/\.chat-coordinating-dot\s*\{[^}]*\}/)?.[0]
    expect(rule).toBeTruthy()
    expect(rule).toMatch(/animation:\s*hive-pulse/)
  })

  test('is disabled inside a prefers-reduced-motion: reduce media query', () => {
    const reduceBlocks =
      css.match(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\}[^}]*\}/g) ?? []
    const matching = reduceBlocks.find((block) => block.includes('.chat-coordinating-dot'))
    expect(matching).toBeTruthy()
    expect(matching).toMatch(/\.chat-coordinating-dot\s*\{\s*animation:\s*none/)
  })
})
