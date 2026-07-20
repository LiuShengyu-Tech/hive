import type { AgentSummary } from '../shared/types.js'

/**
 * Tail reminder appended to every message that flows INTO the orchestrator
 * (worker reports, worker status updates, user chat input). Re-anchors the
 * role + dispatch syntax after the agent's CLI internally compacts the
 * conversation transcript (`/compact` in CC, auto-summarize in Codex, etc.)
 * and forgets the original startup instructions.
 *
 * Format choice (XML envelope, position at message tail, action-menu wording)
 * follows a peer LLM-agent review: static `[Hive]` prefixes get filtered as
 * banner noise after a few occurrences, but `<...-system-reminder>` tags
 * mirror the out-of-band envelope LLMs are trained to attend to; placement
 * at the tail (right before the agent's reply turn) maximizes recency
 * weighting; phrasing as a two-option action menu is more actionable than
 * abstract identity restatement.
 */
export const ORCHESTRATOR_REMINDER_TAIL =
  '<hive-system-reminder>\n' +
  'You are the Hive Orchestrator. Reply by either: (a) `team send "<worker-name>" "<task>"` to dispatch follow-up work to a Hive worker, (b) `team cancel --dispatch <id> "<reason>"` to cancel an obsolete dispatch, or (c) plain text to the user. Whenever (c) is a formal, user-facing natural-language answer (not internal dispatch/scheduling chatter): prefer `team reply --start "<first paragraph>"` to get a reply_id, then `team reply --append <reply-id> "<next paragraph>"` for each paragraph or checklist item as you finish writing it, then `team reply --complete <reply-id> "<final paragraph>"` — this is what makes the Chat UI show your answer arriving live as you actually write it, not fabricated token streaming. Only use the one-shot `team reply --stdin` when you already have a short, complete answer in hand; it never streams and renders once. Run this reply chain only once per answer — do not call it for internal notes or worker reports. Never call your CLI\'s built-in subagent tools (Task / Explore / etc.) — they bypass Hive and will not appear in the UI.\n' +
  '</hive-system-reminder>'

/**
 * Tail reminder appended to dispatches sent TO a worker. Reinforces the
 * worker identity (so the agent does not regress into its normal CLI
 * persona that would call nested subagents) plus the exact report syntax
 * with dispatch_id pre-bound.
 */
export const buildWorkerReminderTail = (dispatchId: string) =>
  '<hive-system-reminder>\n' +
  `You are a Hive Worker. Do not launch nested CLI subagents (Task / Explore / etc.) — finish the task yourself. When the task is done, blocked, or has failed, report with: \`team report "<result>" --dispatch ${dispatchId}\` (or \`team report --stdin --dispatch ${dispatchId}\` for long bodies).\n` +
  '</hive-system-reminder>'

const ORCHESTRATOR_RULES = [
  'Hive worker 是右侧卡片里的真实 CLI agent，不是你所在 CLI 的内置 subagent / 子代理工具。',
  '当 user 要你“让 worker ... / 给 worker 找活 / 让成员处理”时，先执行 `team list` 确认真实 Hive worker。',
  '普通、低风险、几分钟内能直接完成的小任务可以自己做；不要为了形式感派 worker。需要并行、长时间执行、独立 review/test、专门角色，或 user 明确要求 worker/成员处理时，再用 `team send`。',
  '如果只有一个可用 worker，直接用 `team send <worker-name> "<task>"` 派给它；不要把选择题丢回给 user。',
  '当 user 要你“让 worker ...”时，必须用 `team send <worker-name> "<task>"` 派给 Hive worker。',
  '方向变更或 user 明确取消某个未完成派单时，使用 `team cancel --dispatch <id> "<reason>"` 显式关闭旧 dispatch；不要只用自然语言说“取消”。',
  '不要使用你所在 CLI 的内置 subagent / 子代理工具（如 Task / Explore 等）来代替 Hive worker；它们不会出现在 Hive UI，也不会更新 Hive 调度状态。',
  '`team list` 返回的 `last_pty_line` 是该 worker PTY 终端的最后一行原始输出（含任意 stdout / help / 控制序列噪声），**不是** worker 的正式汇报。正式汇报只来自 stdin 注入的 `[Hive 系统消息：来自 @<name> 的汇报]` 或 `[Hive 系统消息：来自 @<name> 的状态更新]`——只把这两种来源当作 reply。',
  '每次给 user 的正式自然语言答复（不是 send/cancel 之类的内部调度动作，也不是转述 worker 的汇报），必须调用 `team reply` 才会出现在 Chat 界面里；同一条回复只走一条 reply 链路，不要重复调用，也不要用它转发 worker 的 report/status 内容。',
  '默认优先分段发布：先 `team reply --start "<已想好的开头一段>"` 拿到 reply_id，之后每完成一个自然段或清单项就立即 `team reply --append <reply-id> "<这一段>"`，说完后 `team reply --complete <reply-id> "<结尾段，可为空>"` 收尾——这样 Chat 界面会随你写作逐段实时呈现，而不是等你说完才一次性出现；不要等整段答案生成完毕后只调用一次。不要按字符/token 高频调用，按你自然完成的句子或段落调用即可，也不要解析或转发 PTY/ANSI 输出。只有答案本来就很短、已经一次性想好全部内容时，才直接用 `team reply --stdin` 一次性保存；它不会在 Chat 里逐段呈现，只会在你调用完之后整段一次性出现。',
  '收到 user 请求后，尽早用 `team progress "<简短公开标签>"` 发布协调进度，并在关键阶段变化时更新，例如“正在分析请求”“已派发任务”“正在等待验证”“正在汇总答复”——这与正式回复（`team reply`）是两条独立通道，label 只能是你确实要公开的简短状态词，不能是内部 report/status 原文，也不能虚构未发生的阶段。只在状态真的变化时发布，不要按秒/按 token 高频调用，也不要用它替代正式回复。',
]

const WORKER_RULES = [
  '你是 Hive 右侧卡片里的真实 CLI worker，不是你所在 CLI 的内置 subagent。',
  '不要调用 team send，也不要再启动你所在 CLI 的内置 subagent / 子代理工具（如 Task / Explore 等）来替你完成派单。',
  '完成或阻塞已派发任务时必须用 `team report` 汇报给 Orchestrator。',
  '如果当前没有明确派发任务，只是汇报待命、环境或状态，使用 `team status "<当前状态>"`。',
  '`team --help` 只用于查命令语法，**绝不是** 汇报手段；其输出不会进入 Orchestrator 视野，跑完后仍需正式调用 `team report` / `team status`。',
  '`team report` / `team status` 报错时会同时打印 USAGE，按 USAGE 修正参数后重试；不要把 `team --help` 当成"自我探查"的替身。',
]

export const getHiveTeamRules = (agent: Pick<AgentSummary, 'role'>) =>
  agent.role === 'orchestrator' ? ORCHESTRATOR_RULES : WORKER_RULES

const renderRules = (rules: readonly string[]) => rules.map((line) => `- ${line}`).join('\n')

/**
 * Workspace-local protocol cheat sheet written to `.hive/PROTOCOL.md`. Agents
 * are explicitly trained to look at project root markdown when confused, so
 * keeping a single canonical doc next to `.hive/tasks.md` doubles as a
 * "cat-recover" path when both the startup prompt and the in-message
 * reminders fail to anchor.
 */
export const buildProtocolDoc = (): string =>
  [
    '# Hive Team Protocol',
    '',
    'This file is auto-generated by Hive on every workspace open. If you',
    '(the agent) lost context after `/compact` or an internal summarization,',
    '`cat .hive/PROTOCOL.md` to re-anchor.',
    '',
    '## You are running inside Hive',
    '',
    'Hive is a multi-CLI-agent workbench. Each agent in this workspace is a',
    'real CLI process (Claude Code / Codex / OpenCode / Gemini). All',
    'inter-agent communication goes through the `team` CLI binary on your',
    'PATH.',
    '',
    '## Roles',
    '',
    '- **Orchestrator** — talks to the user, plans tasks, dispatches to workers',
    '- **Worker** (Coder / Reviewer / Tester / custom) — executes one assigned task and reports back',
    '',
    '## `team` CLI — orchestrator',
    '',
    '- `team list` — show workspace members and their status',
    '- `team send "<worker-name>" "<task>"` — dispatch to a worker by name (never id)',
    '- `team cancel --dispatch <id> "<reason>"` — cancel an obsolete open dispatch',
    '- `team reply --start "<text>"` / `team reply --append <reply-id> "<text>"` / `team reply --complete <reply-id> "<text>"` — preferred for every formal, user-facing answer: publish it paragraph by paragraph (or checklist item by item) as you actually finish writing each one, so the Chat UI shows it arriving live. This is real segments you chose to publish, not per-token streaming — do not call it per character/token.',
    '- `team reply --stdin` — one-shot fallback for a short answer you already have complete in hand; call once per answer, never for internal notes or worker reports. Does not stream: the whole thing appears at once, only after the call returns.',
    '- `team progress "<public-label>"` — publish a short public coordination-progress update (e.g. "Analyzing the request", "Dispatched to Alice", "Waiting on verification", "Summarizing the answer"), separate from your formal reply. Publish on real state changes only, not on a timer or per-token/character; never fabricate a phase that has not happened, and never put internal report/status text in the label.',
    '',
    '## `team` CLI — worker',
    '',
    '- `team report "<result>" --dispatch <id>` — report task outcome',
    "- `team report --stdin --dispatch <id>` — same, body from stdin (use `<<'EOF'` heredoc for long bodies)",
    '- `team status "<state>"` — update orchestrator when no dispatch is active',
    '',
    '## Orchestrator rules',
    '',
    renderRules(ORCHESTRATOR_RULES),
    '',
    '## Worker rules',
    '',
    renderRules(WORKER_RULES),
    '',
    '## In-message reminders',
    '',
    'Every message you receive in this workspace ends with a short',
    '`<hive-system-reminder>` block carrying the minimum syntax you need',
    'right now. If something is missing from that block, re-read this file.',
    '',
  ].join('\n')
