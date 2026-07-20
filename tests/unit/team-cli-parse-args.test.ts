import { describe, expect, test } from 'vitest'

import {
  parseCancelArgs,
  parseProgressArgs,
  parseReplyArgs,
  parseReportArgs,
} from '../../src/cli/team.js'

describe('parseReportArgs', () => {
  test('accepts the legacy positional-first form', () => {
    const parsed = parseReportArgs(['done', '--dispatch', 'abc', '--artifact', 'src/foo.ts'])
    expect(parsed).toEqual({
      result: 'done',
      dispatchId: 'abc',
      artifacts: ['src/foo.ts'],
      useStdin: false,
    })
  })

  test('accepts flags before the positional result', () => {
    const parsed = parseReportArgs(['--dispatch', 'abc', 'done'])
    expect(parsed).toEqual({
      result: 'done',
      dispatchId: 'abc',
      artifacts: [],
      useStdin: false,
    })
  })

  test('accepts mixed flag and positional ordering', () => {
    const parsed = parseReportArgs([
      '--artifact',
      'src/a.ts',
      'done',
      '--dispatch',
      'abc',
      '--artifact',
      'src/b.ts',
    ])
    expect(parsed).toEqual({
      result: 'done',
      dispatchId: 'abc',
      artifacts: ['src/a.ts', 'src/b.ts'],
      useStdin: false,
    })
  })

  test('treats --success and --failed as backward-compatible no-ops', () => {
    const parsed = parseReportArgs(['done', '--success', '--failed'])
    expect(parsed).toEqual({
      result: 'done',
      dispatchId: undefined,
      artifacts: [],
      useStdin: false,
    })
  })

  test('--stdin marks the body as deferred to stdin and leaves result null', () => {
    const parsed = parseReportArgs(['--stdin', '--dispatch', 'abc'])
    expect(parsed).toEqual({
      result: null,
      dispatchId: 'abc',
      artifacts: [],
      useStdin: true,
    })
  })

  test('--stdin works regardless of where it appears in argv', () => {
    expect(parseReportArgs(['--dispatch', 'abc', '--stdin']).useStdin).toBe(true)
    expect(parseReportArgs(['--artifact', 'a.ts', '--stdin']).useStdin).toBe(true)
  })

  test('--stdin combined with a positional is rejected', () => {
    try {
      parseReportArgs(['done', '--stdin'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('--stdin is mutually exclusive with a positional argument')
      expect(message).toContain('Usage:')
      return
    }
    throw new Error('expected parseReportArgs to throw')
  })

  test('--stdin works on the status command and reports against the status usage line', () => {
    expect(parseReportArgs(['--stdin'], 'status')).toEqual({
      result: null,
      dispatchId: undefined,
      artifacts: [],
      useStdin: true,
    })
    try {
      parseReportArgs(['working', '--stdin'], 'status')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('--stdin is mutually exclusive with a positional argument')
      expect(message).toContain('Usage: team status')
      return
    }
    throw new Error('expected parseReportArgs to throw')
  })

  describe('error messages embed the usage line', () => {
    test('--dispatch without a value', () => {
      try {
        parseReportArgs(['done', '--dispatch'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('--dispatch requires a value')
        expect(message).toContain('Usage: team report')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('--artifact followed by another flag', () => {
      try {
        parseReportArgs(['done', '--artifact', '--dispatch', 'abc'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('--artifact requires a value')
        expect(message).toContain('Usage:')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('unknown flag', () => {
      try {
        parseReportArgs(['done', '--unknown'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('Unknown argument: --unknown')
        expect(message).toContain('Usage:')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('missing positional result hints at --stdin', () => {
      try {
        parseReportArgs(['--dispatch', 'abc'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('Missing <result>')
        expect(message).toContain('--stdin to read it from stdin')
        expect(message).toContain('Usage: team report')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('multiple positional results are rejected', () => {
      try {
        parseReportArgs(['first', 'second', '--dispatch', 'abc'])
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('Expected exactly one result positional, got 2')
        expect(message).toContain('"first"')
        expect(message).toContain('"second"')
        expect(message).toContain('Usage:')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('--dispatch on a status command points back to team report', () => {
      try {
        parseReportArgs(['working', '--dispatch', 'abc'], 'status')
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('team status does not accept --dispatch')
        expect(message).toContain('Usage: team status')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })

    test('status command missing positional uses status usage line', () => {
      try {
        parseReportArgs([], 'status')
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        expect(message).toContain('Missing <current status>')
        expect(message).toContain('Usage: team status')
        return
      }
      throw new Error('expected parseReportArgs to throw')
    })
  })
})

describe('parseCancelArgs', () => {
  test('requires a dispatch id and joins multi-word reasons', () => {
    expect(parseCancelArgs(['--dispatch', 'dispatch-1', 'Direction', 'changed'])).toEqual({
      dispatchId: 'dispatch-1',
      reason: 'Direction changed',
    })
  })

  test('rejects missing dispatch id with cancel usage', () => {
    try {
      parseCancelArgs(['Direction changed'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Missing --dispatch <dispatch-id>')
      expect(message).toContain('Usage: team cancel')
      return
    }
    throw new Error('expected parseCancelArgs to throw')
  })
})

describe('parseReplyArgs', () => {
  test('accepts a positional text argument', () => {
    expect(parseReplyArgs(['All done, see the summary above.'])).toEqual({
      result: 'All done, see the summary above.',
      useStdin: false,
    })
  })

  test('--stdin marks the body as deferred to stdin and leaves result null', () => {
    expect(parseReplyArgs(['--stdin'])).toEqual({ result: null, useStdin: true })
  })

  test('--stdin combined with a positional is rejected', () => {
    try {
      parseReplyArgs(['done', '--stdin'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('--stdin is mutually exclusive with a positional argument')
      expect(message).toContain('Usage: team reply')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('missing positional text hints at --stdin', () => {
    try {
      parseReplyArgs([])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Missing <text>')
      expect(message).toContain('--stdin to read it from stdin')
      expect(message).toContain('Usage: team reply')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('unknown flag is rejected', () => {
    try {
      parseReplyArgs(['done', '--dispatch', 'abc'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Unknown argument: --dispatch')
      expect(message).toContain('Usage: team reply')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('multiple positional texts are rejected', () => {
    try {
      parseReplyArgs(['first', 'second'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Expected at most one text positional, got 2')
      expect(message).toContain('"first"')
      expect(message).toContain('"second"')
      expect(message).toContain('Usage: team reply')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('--start with no text is valid (empty first chunk)', () => {
    expect(parseReplyArgs(['--start'])).toEqual({
      replyId: undefined,
      result: null,
      segment: 'start',
      useStdin: false,
    })
  })

  test('--start accepts an initial chunk of text', () => {
    expect(parseReplyArgs(['--start', 'Here is'])).toEqual({
      replyId: undefined,
      result: 'Here is',
      segment: 'start',
      useStdin: false,
    })
  })

  test('--append requires a reply-id and accepts a chunk', () => {
    expect(parseReplyArgs(['--append', 'reply-1', ' the plan.'])).toEqual({
      replyId: 'reply-1',
      result: ' the plan.',
      segment: 'append',
      useStdin: false,
    })
  })

  test('--complete requires a reply-id and allows an empty final chunk', () => {
    expect(parseReplyArgs(['--complete', 'reply-1'])).toEqual({
      replyId: 'reply-1',
      result: null,
      segment: 'complete',
      useStdin: false,
    })
  })

  test('--append without a reply-id value is rejected', () => {
    try {
      parseReplyArgs(['--append'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('--append requires a <reply-id> value')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('combining --start and --complete is rejected', () => {
    try {
      parseReplyArgs(['--start', '--complete', 'reply-1'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Only one of --start / --append / --complete may be used')
      return
    }
    throw new Error('expected parseReplyArgs to throw')
  })

  test('--append works with --stdin instead of a positional chunk', () => {
    expect(parseReplyArgs(['--append', 'reply-1', '--stdin'])).toEqual({
      replyId: 'reply-1',
      result: null,
      segment: 'append',
      useStdin: true,
    })
  })
})

describe('parseProgressArgs', () => {
  test('accepts a positional label argument', () => {
    expect(parseProgressArgs(['Analyzing the request'])).toEqual({
      label: 'Analyzing the request',
      useStdin: false,
    })
  })

  test('--stdin marks the label as deferred to stdin and leaves label null', () => {
    expect(parseProgressArgs(['--stdin'])).toEqual({ label: null, useStdin: true })
  })

  test('--stdin combined with a positional is rejected', () => {
    try {
      parseProgressArgs(['done', '--stdin'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('--stdin is mutually exclusive with a positional argument')
      expect(message).toContain('Usage: team progress')
      return
    }
    throw new Error('expected parseProgressArgs to throw')
  })

  test('missing positional label hints at --stdin', () => {
    try {
      parseProgressArgs([])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Missing <public-label>')
      expect(message).toContain('--stdin to read it from stdin')
      expect(message).toContain('Usage: team progress')
      return
    }
    throw new Error('expected parseProgressArgs to throw')
  })

  test('unknown flag is rejected', () => {
    try {
      parseProgressArgs(['done', '--dispatch', 'abc'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Unknown argument: --dispatch')
      expect(message).toContain('Usage: team progress')
      return
    }
    throw new Error('expected parseProgressArgs to throw')
  })

  test('multiple positional labels are rejected', () => {
    try {
      parseProgressArgs(['first', 'second'])
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      expect(message).toContain('Expected exactly one <public-label> positional, got 2')
      expect(message).toContain('"first"')
      expect(message).toContain('"second"')
      expect(message).toContain('Usage: team progress')
      return
    }
    throw new Error('expected parseProgressArgs to throw')
  })
})
