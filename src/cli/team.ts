import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const REQUIRED_ENV_KEYS = [
  'HIVE_PORT',
  'HIVE_PROJECT_ID',
  'HIVE_AGENT_ID',
  'HIVE_AGENT_TOKEN',
] as const

type HiveEnvKey = (typeof REQUIRED_ENV_KEYS)[number]

interface HiveEnv {
  HIVE_PORT: string
  HIVE_PROJECT_ID: string
  HIVE_AGENT_ID: string
  HIVE_AGENT_TOKEN: string
}

const TEAM_USAGE = [
  'Usage:',
  '  team list',
  '  team send <worker-name> "<task>"',
  '  team cancel --dispatch <dispatch-id> "<reason>"',
  '  team report "<result>" [--dispatch <dispatch-id>] [--artifact <path>]',
  '  team report --stdin [--dispatch <dispatch-id>] [--artifact <path>]',
  '  team status "<current status>" [--artifact <path>]',
  '  team status --stdin [--artifact <path>]',
  '  team reply "<text>"                                  (Orchestrator only, complete reply)',
  '  team reply --stdin                                    (Orchestrator only, complete reply)',
  '  team reply --start ["<text>"|--stdin]                  (Orchestrator only, begin a segmented reply)',
  '  team reply --append <reply-id> ["<text>"|--stdin]      (Orchestrator only, add a segment)',
  '  team reply --complete <reply-id> ["<text>"|--stdin]    (Orchestrator only, finish a segmented reply)',
  '  team progress "<public-label>"                        (Orchestrator only, public coordination-progress update)',
  '  team progress --stdin                                  (Orchestrator only, same, body from stdin)',
  '',
  'Flags can appear in any order. Use --stdin to pipe long bodies and avoid shell-escaping issues.',
  "Use a quoted heredoc (<<'EOF') so $vars, backticks, and command substitutions stay literal:",
  "  team report --stdin --dispatch <id> <<'EOF'",
  '  ... long report ...',
  '  EOF',
  '',
  'For role rules, workflow, and recovery instructions, see .hive/PROTOCOL.md',
].join('\n')

const getHiveEnv = (): HiveEnv => {
  const values = Object.fromEntries(
    REQUIRED_ENV_KEYS.map((key) => [key, process.env[key]])
  ) as Partial<Record<HiveEnvKey, string>>

  if (REQUIRED_ENV_KEYS.some((key) => !values[key])) {
    throw new Error('Missing required Hive environment variables')
  }

  return values as HiveEnv
}

const getBaseUrl = (env: HiveEnv) => `http://127.0.0.1:${env.HIVE_PORT}`

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const describeFetchError = (baseUrl: string, error: unknown) => {
  const cause =
    error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : ''
  const message = error instanceof Error ? error.message : String(error)
  return `Failed to reach Akkoord runtime at ${baseUrl}: ${message}${cause}. Check HIVE_PORT and make sure the Akkoord runtime is still running.`
}

const fetchRuntime = async (baseUrl: string, path: string, init: RequestInit) => {
  try {
    return await fetch(`${baseUrl}${path}`, init)
  } catch (error) {
    throw new Error(describeFetchError(baseUrl, error))
  }
}

const readHttpErrorDetail = async (response: Response) => {
  const text = await response.text().catch(() => '')
  const trimmed = text.trim()
  if (!trimmed) return ''

  try {
    const body = JSON.parse(trimmed) as { error?: unknown }
    if (typeof body.error === 'string' && body.error.trim()) {
      return body.error.trim()
    }
  } catch {
    // Non-JSON responses still carry useful diagnostics in their text body.
  }

  return trimmed
}

const throwHttpError = async (response: Response): Promise<never> => {
  const detail = await readHttpErrorDetail(response)
  throw new Error(
    detail
      ? `Request failed with status ${response.status}: ${detail}`
      : `Request failed with status ${response.status}`
  )
}

const postJson = async (baseUrl: string, path: string, body: unknown) => {
  const response = await fetchRuntime(baseUrl, path, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })

  if (!response.ok) {
    await throwHttpError(response)
  }

  return response
}

interface TeamReportResponse {
  dispatch_id: string | null
  forward_error?: string | null
  forwarded?: boolean
  ok: true
}

interface ParsedCancelArgs {
  dispatchId: string
  reason: string
}

const REPORT_USAGE =
  'Usage: team report (<result> | --stdin) [--dispatch <dispatch-id>] [--artifact <path>]'
const STATUS_USAGE = 'Usage: team status (<current status> | --stdin) [--artifact <path>]'
const CANCEL_USAGE = 'Usage: team cancel --dispatch <dispatch-id> <reason>'
const REPLY_USAGE = [
  'Usage: team reply (<text> | --stdin) | team reply --start [<text> | --stdin] | team reply (--append | --complete) <reply-id> [<text> | --stdin]',
  '',
  'Prefer the segmented form for every formal, user-facing answer — it makes the Chat UI show your',
  'answer arriving live, one real paragraph/checklist item at a time, as you actually finish writing it',
  '(not per-token/character streaming, and never parsed from PTY output):',
  '  team reply --start "First paragraph, already finished."',
  '  # -> prints {"reply_id":"<id>", ...} — capture <id> for the following calls',
  '  team reply --append <id> "Next paragraph, once you finish writing it."',
  '  team reply --complete <id> "Final paragraph (can be empty)."',
  '',
  'The one-shot `team reply "<text>"` / `team reply --stdin` form is a fallback for a short answer you',
  'already have complete in hand — it never streams, and renders all at once.',
].join('\n')
const PROGRESS_USAGE = [
  'Usage: team progress <public-label> | team progress --stdin',
  '',
  'Publish a short, public coordination-progress update — visible in the Chat UI as a live timeline,',
  'separate from your formal reply. Examples:',
  '  team progress "Analyzing the request"',
  '  team progress "Dispatched to Alice"',
  '  team progress "Waiting on verification"',
  '  team progress "Summarizing the answer"',
  '',
  'Orchestrator only. Publish on real state changes, not on a timer or per-token/character — and never',
  'the content of a formal answer (use `team reply` for that) or worker report/status text.',
].join('\n')

const usageFor = (command: string) =>
  command === 'status'
    ? STATUS_USAGE
    : command === 'reply'
      ? REPLY_USAGE
      : command === 'progress'
        ? PROGRESS_USAGE
        : REPORT_USAGE

const withUsage = (message: string, command: string) => `${message}\n\n${usageFor(command)}`

export interface ParsedReportArgs {
  artifacts: string[]
  dispatchId: string | undefined
  result: string | null
  useStdin: boolean
}

export const parseReportArgs = (args: string[], command = 'report'): ParsedReportArgs => {
  const positionals: string[] = []
  const artifacts: string[] = []
  let dispatchId: string | undefined
  let useStdin = false

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === undefined) continue

    // Backward-compatible no-op: reports are interpreted from their text.
    if (arg === '--success' || arg === '--failed') continue

    if (arg === '--stdin') {
      useStdin = true
      continue
    }

    if (arg === '--artifact') {
      const next = args[index + 1]
      if (next === undefined || next.startsWith('--')) {
        throw new Error(withUsage('--artifact requires a value', command))
      }
      artifacts.push(next)
      index += 1
      continue
    }

    if (arg === '--dispatch') {
      if (command === 'status') {
        throw new Error(
          withUsage(
            'team status does not accept --dispatch; use team report for assigned work',
            command
          )
        )
      }
      const next = args[index + 1]
      if (next === undefined || next.startsWith('--')) {
        throw new Error(withUsage('--dispatch requires a value', command))
      }
      dispatchId = next
      index += 1
      continue
    }

    if (arg.startsWith('--')) {
      throw new Error(withUsage(`Unknown argument: ${arg}`, command))
    }

    positionals.push(arg)
  }

  if (useStdin && positionals.length > 0) {
    throw new Error(
      withUsage(
        '--stdin is mutually exclusive with a positional argument; pass the body on stdin or as an argument, not both',
        command
      )
    )
  }

  if (!useStdin && positionals.length === 0) {
    const label = command === 'status' ? '<current status>' : '<result>'
    throw new Error(withUsage(`Missing ${label} (or pass --stdin to read it from stdin)`, command))
  }
  if (positionals.length > 1) {
    const label = command === 'status' ? 'status' : 'result'
    throw new Error(
      withUsage(
        `Expected exactly one ${label} positional, got ${positionals.length}: ${positionals
          .map((value) => JSON.stringify(value))
          .join(', ')}`,
        command
      )
    )
  }

  return { result: useStdin ? null : (positionals[0] ?? null), artifacts, dispatchId, useStdin }
}

export const parseCancelArgs = (args: string[]): ParsedCancelArgs => {
  const positionals: string[] = []
  let dispatchId: string | undefined

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === undefined) continue

    if (arg === '--dispatch') {
      const next = args[index + 1]
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`--dispatch requires a value\n\n${CANCEL_USAGE}`)
      }
      dispatchId = next
      index += 1
      continue
    }

    if (arg.startsWith('--')) {
      throw new Error(`Unknown argument: ${arg}\n\n${CANCEL_USAGE}`)
    }

    positionals.push(arg)
  }

  if (!dispatchId) {
    throw new Error(`Missing --dispatch <dispatch-id>\n\n${CANCEL_USAGE}`)
  }
  if (positionals.length === 0) {
    throw new Error(`Missing <reason>\n\n${CANCEL_USAGE}`)
  }

  const reason = positionals.join(' ').trim()
  if (!reason) {
    throw new Error(`Missing <reason>\n\n${CANCEL_USAGE}`)
  }

  return { dispatchId, reason }
}

export type ReplySegment = 'start' | 'append' | 'complete'

export interface ParsedReplyArgs {
  replyId: string | undefined
  result: string | null
  segment: ReplySegment | undefined
  useStdin: boolean
}

export const parseReplyArgs = (args: string[]): ParsedReplyArgs => {
  const positionals: string[] = []
  let useStdin = false
  let segment: ReplySegment | undefined
  let replyId: string | undefined

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === undefined) continue

    if (arg === '--stdin') {
      useStdin = true
      continue
    }

    if (arg === '--start' || arg === '--append' || arg === '--complete') {
      if (segment) {
        throw new Error(
          withUsage('Only one of --start / --append / --complete may be used', 'reply')
        )
      }
      segment = arg === '--start' ? 'start' : arg === '--append' ? 'append' : 'complete'
      if (segment !== 'start') {
        const next = args[index + 1]
        if (next === undefined || next.startsWith('--')) {
          throw new Error(withUsage(`${arg} requires a <reply-id> value`, 'reply'))
        }
        replyId = next
        index += 1
      }
      continue
    }

    if (arg.startsWith('--')) {
      throw new Error(withUsage(`Unknown argument: ${arg}`, 'reply'))
    }

    positionals.push(arg)
  }

  if (useStdin && positionals.length > 0) {
    throw new Error(
      withUsage(
        '--stdin is mutually exclusive with a positional argument; pass the body on stdin or as an argument, not both',
        'reply'
      )
    )
  }
  if (positionals.length > 1) {
    throw new Error(
      withUsage(
        `Expected at most one text positional, got ${positionals.length}: ${positionals
          .map((value) => JSON.stringify(value))
          .join(', ')}`,
        'reply'
      )
    )
  }

  // One-shot (no --start/--append/--complete): text is required, same as
  // the original complete-reply contract.
  if (!segment) {
    if (!useStdin && positionals.length === 0) {
      throw new Error(withUsage('Missing <text> (or pass --stdin to read it from stdin)', 'reply'))
    }
    return {
      replyId: undefined,
      result: useStdin ? null : (positionals[0] ?? null),
      segment: undefined,
      useStdin,
    }
  }

  // Segmented: an empty chunk is valid (e.g. --start with no text yet, or
  // --complete with nothing left to append).
  return { replyId, result: useStdin ? null : (positionals[0] ?? null), segment, useStdin }
}

export interface ParsedProgressArgs {
  label: string | null
  useStdin: boolean
}

export const parseProgressArgs = (args: string[]): ParsedProgressArgs => {
  const positionals: string[] = []
  let useStdin = false

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === undefined) continue

    if (arg === '--stdin') {
      useStdin = true
      continue
    }

    if (arg.startsWith('--')) {
      throw new Error(withUsage(`Unknown argument: ${arg}`, 'progress'))
    }

    positionals.push(arg)
  }

  if (useStdin && positionals.length > 0) {
    throw new Error(
      withUsage(
        '--stdin is mutually exclusive with a positional argument; pass the label on stdin or as an argument, not both',
        'progress'
      )
    )
  }
  if (!useStdin && positionals.length === 0) {
    throw new Error(
      withUsage('Missing <public-label> (or pass --stdin to read it from stdin)', 'progress')
    )
  }
  if (positionals.length > 1) {
    throw new Error(
      withUsage(
        `Expected exactly one <public-label> positional, got ${positionals.length}: ${positionals
          .map((value) => JSON.stringify(value))
          .join(', ')}`,
        'progress'
      )
    )
  }

  return { label: useStdin ? null : (positionals[0] ?? null), useStdin }
}

export const readStdinToString = async (command = 'report'): Promise<string> => {
  if (process.stdin.isTTY) {
    throw new Error(
      withUsage(
        '--stdin requires piped input, but stdin is a TTY. Did you forget to pipe content in?',
        command
      )
    )
  }
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const content = Buffer.concat(chunks).toString('utf8')
  if (!content.trim()) {
    throw new Error(withUsage('--stdin received empty input', command))
  }
  return content
}

export const runTeamCommand = async (argv: string[]) => {
  const [command, ...args] = argv

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(TEAM_USAGE)
    return
  }

  if (command === 'list') {
    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    const response = await fetchRuntime(baseUrl, `/api/workspaces/${env.HIVE_PROJECT_ID}/team`, {
      method: 'GET',
      headers: {
        'x-hive-agent-id': env.HIVE_AGENT_ID,
        'x-hive-agent-token': env.HIVE_AGENT_TOKEN,
      },
    })

    if (!response.ok) {
      await throwHttpError(response)
    }

    console.log(JSON.stringify(await response.json()))
    return
  }

  if (command === 'send') {
    const [workerName, ...taskParts] = args
    const task = taskParts.join(' ').trim()
    if (!workerName || !task || uuidPattern.test(workerName)) {
      throw new Error('Usage: team send <worker-name> <task>')
    }

    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    const response = await postJson(baseUrl, '/api/team/send', {
      hive_port: env.HIVE_PORT,
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      to: workerName,
      text: task,
    })
    console.log(JSON.stringify(await response.json()))
    return
  }

  if (command === 'cancel') {
    const cancel = parseCancelArgs(args)
    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    await postJson(baseUrl, '/api/team/cancel', {
      dispatch_id: cancel.dispatchId,
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      reason: cancel.reason,
    })
    return
  }

  if (command === 'status') {
    const report = parseReportArgs(args, 'status')
    const body = report.useStdin ? await readStdinToString('status') : (report.result ?? '')

    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    const response = await postJson(baseUrl, '/api/team/status', {
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      result: body,
      artifacts: report.artifacts,
    })
    const payload = (await response.json()) as TeamReportResponse
    if (payload.forwarded === false && payload.forward_error) {
      console.error(
        `Hive recorded the status update, but could not deliver it to Orchestrator in real time: ${payload.forward_error}`
      )
    }
    return
  }

  if (command === 'report') {
    const report = parseReportArgs(args)
    const body = report.useStdin ? await readStdinToString('report') : (report.result ?? '')

    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    const response = await postJson(baseUrl, '/api/team/report', {
      ...(report.dispatchId ? { dispatch_id: report.dispatchId } : {}),
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      result: body,
      artifacts: report.artifacts,
    })
    const payload = (await response.json()) as TeamReportResponse
    if (payload.forwarded === false && payload.forward_error) {
      console.error(
        `Hive recorded the report, but could not deliver it to Orchestrator in real time: ${payload.forward_error}`
      )
    }
    return
  }

  if (command === 'reply') {
    const reply = parseReplyArgs(args)
    const body = reply.useStdin ? await readStdinToString('reply') : (reply.result ?? '')

    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)

    if (!reply.segment) {
      await postJson(baseUrl, '/api/team/reply', {
        project_id: env.HIVE_PROJECT_ID,
        from_agent_id: env.HIVE_AGENT_ID,
        token: env.HIVE_AGENT_TOKEN,
        text: body,
      })
      return
    }

    // Segmented calls print the JSON response so the caller can capture
    // `reply_id` from `--start` and pass it to the following `--append` /
    // `--complete` calls in the same turn.
    const response = await postJson(baseUrl, '/api/team/reply', {
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      text: body,
      segment: reply.segment,
      ...(reply.replyId ? { reply_id: reply.replyId } : {}),
    })
    console.log(JSON.stringify(await response.json()))
    return
  }

  if (command === 'progress') {
    const progress = parseProgressArgs(args)
    const label = progress.useStdin ? await readStdinToString('progress') : (progress.label ?? '')

    const env = getHiveEnv()
    const baseUrl = getBaseUrl(env)
    const response = await postJson(baseUrl, '/api/team/progress', {
      project_id: env.HIVE_PROJECT_ID,
      from_agent_id: env.HIVE_AGENT_ID,
      token: env.HIVE_AGENT_TOKEN,
      label,
    })
    console.log(JSON.stringify(await response.json()))
    return
  }

  throw new Error('Unsupported team command')
}

const isMainModule = process.argv[1]
  ? fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
  : false

if (isMainModule) {
  void runTeamCommand(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
