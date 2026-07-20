import { describe, expect, test } from 'vitest'

import { parseReplyBlocks } from '../../web/src/console/reply-checklist.js'

describe('parseReplyBlocks', () => {
  test('plain text with no checklist lines returns a single text block', () => {
    expect(parseReplyBlocks('Done — verified the fix locally.')).toEqual([
      { type: 'text', content: 'Done — verified the fix locally.' },
    ])
  })

  test('empty text returns no blocks', () => {
    expect(parseReplyBlocks('')).toEqual([])
    expect(parseReplyBlocks('   \n  \n')).toEqual([])
  })

  test('recognizes `-`, `*`, and `+` as checklist markers, with checked/unchecked variants', () => {
    const text = ['- [ ] first', '* [x] second', '+ [X] third'].join('\n')
    expect(parseReplyBlocks(text)).toEqual([
      {
        type: 'checklist',
        items: [
          { checked: false, label: 'first' },
          { checked: true, label: 'second' },
          { checked: true, label: 'third' },
        ],
      },
    ])
  })

  test('interleaves text and checklist blocks in original order', () => {
    const text = [
      'Here is the plan:',
      '- [ ] write the migration',
      '- [x] run it locally',
      '',
      'Ping me if anything looks off.',
    ].join('\n')

    expect(parseReplyBlocks(text)).toEqual([
      { type: 'text', content: 'Here is the plan:' },
      {
        type: 'checklist',
        items: [
          { checked: false, label: 'write the migration' },
          { checked: true, label: 'run it locally' },
        ],
      },
      { type: 'text', content: 'Ping me if anything looks off.' },
    ])
  })

  test('two checklist groups separated by text produce two separate checklist blocks', () => {
    const text = ['- [ ] a', 'context in between', '- [ ] b'].join('\n')
    expect(parseReplyBlocks(text)).toEqual([
      { type: 'checklist', items: [{ checked: false, label: 'a' }] },
      { type: 'text', content: 'context in between' },
      { type: 'checklist', items: [{ checked: false, label: 'b' }] },
    ])
  })

  test('a line that merely mentions brackets without the checklist shape stays plain text', () => {
    const text = 'The array is [x] indexed, not a checklist.'
    expect(parseReplyBlocks(text)).toEqual([{ type: 'text', content: text }])
  })

  test('indented checklist lines are still recognized', () => {
    expect(parseReplyBlocks('  - [ ] indented item')).toEqual([
      { type: 'checklist', items: [{ checked: false, label: 'indented item' }] },
    ])
  })
})
