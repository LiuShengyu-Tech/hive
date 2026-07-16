# 聊天式中控台与 Member 活跃度优化说明

本文档记录 `feature/chat-console-activity` 分支相对 `main` 的主要改动、解决的问题、设计边界、验证结果和后续待办，便于未来同步上游源码版本时迁移或重新评估这些改动。

## 背景与目标

原有 Hive 工作区以 xterm 终端为主要交互界面。它适合完整呈现 CLI 的原始输出，但不适合作为用户观察编排关系的唯一界面：

- 用户难以快速看出任务由谁派发给谁。
- Agent 间的内部消息正文不应直接暴露给前端。
- `idle / working / stopped` 只描述协议状态，不能准确说明 Member 此刻是否真的有运行活动。
- 用户仍然需要一个可回退的原始终端，用于查看交互式 CLI、ANSI 输出或非结构化内容。

本分支的目标是增加聊天式中控调度台和独立的运行活跃度观察层，同时保持现有 team 协议、PTY 能力和公共 Agent 状态模型不变。

## 已解决的主要问题

### 1. 增加聊天式中控台

工作区默认展示 Console 视图，主要包含：

- 用户输入消息。
- 脱敏后的任务派发轨迹。
- 派发状态变化。
- Agent 状态概览。
- 用户向 Orchestrator 发送输入的入口。

原有 xterm 界面没有删除，可通过“诊断终端”进入，并可返回 Console。

主要前端文件：

- `web/src/console/ConsolePane.tsx`
- `web/src/console/ActivityFeed.tsx`
- `web/src/console/AgentStatusList.tsx`
- `web/src/console/useChatActivity.ts`
- `web/src/WorkspaceDetail.tsx`

### 2. 前端不读取 Agent 间通信正文

聊天活动流只展示调度元数据，例如：

- 谁向谁派发了任务。
- 派发处于 queued、submitted、reported 或 cancelled。
- Agent 何时发送了状态信号。

以下内容不会通过新的活动接口返回：

- Agent 间派发正文。
- report 正文。
- status 正文。
- artifacts 内容和路径。

只有用户自己输入的 `user_input` 会携带 `text`。

脱敏不是只依赖前端隐藏，而是在两层完成：

1. SQLite 查询只选择允许暴露的字段。
2. Serializer 按活动类型使用白名单构造响应对象。

主要后端文件：

- `src/server/chat-activity-store.ts`
- `src/server/chat-activity-serializer.ts`
- `src/server/routes-chat-activity.ts`

新增接口：

```text
GET /api/ui/workspaces/:workspaceId/activity
```

接口使用 UI Token 鉴权，HTTP JSON 边界继续保持 snake_case。

### 3. 修复活动流增量轮询丢失状态变化

最初的增量查询只按 dispatch 的 `created_at` 过滤，会遗漏同一个 dispatch 后续从 submitted 更新为 reported 或 cancelled 的变化。

本分支改为：

- dispatch 游标使用其可见更新时间。
- 查询在时间边界上保留重叠。
- 前端以 dispatch ID 去重并用新状态替换旧状态。
- 游标回退 1ms，避免同毫秒事件被跳过。

因此同一个派发的后续状态变化可以持续显示，而不会因为创建时间不变而永久丢失。

### 4. 增加 Member 真实活跃度观察层

公共 Agent 状态仍然只有：

```text
idle | working | stopped
```

本分支没有修改该协议，而是在 team-list payload 中增加 UI/诊断使用的第二层观察字段：

```text
active | waiting | quiet | possibly_stalled | offline
```

判断信号包括：

- 最近 PTY 输出。
- 最近一次成功写入 Agent stdin。
- Agent 最近发送的 team status 或 report。
- 当前 Agent run 的启动时间。
- 是否存在 live run。
- 是否有待处理 dispatch。

核心文件：

- `src/server/agent-activity-tracker.ts`
- `src/server/agent-activity-classifier.ts`
- `src/server/team-list-enrichment.ts`
- `src/server/team-list-serializer.ts`

### 5. 修复“旧状态导致新任务误判 active”

如果 Member 刚完成上一项任务并发送过 status，几秒后又收到新任务，不能因为旧 status 仍处于 30 秒窗口内，就把新任务立即判断为 active。

分类器现在遵循“最新事件优先”：

- 新的 `stdin_write` 或 `run_started` 会把 Member 标为 waiting。
- 只有在这之后出现更新的 PTY 输出、status 或 report，才升级为 active。

这样可以区分“服务器已经把任务交给 Agent”和“Agent 已经对这项新任务产生实际活动”。

### 6. 无任务的 Member 不会被误报为停滞

当 `pending_task_count` 为 0 时，即使 Agent 长时间没有输出，也不会被标为 `possibly_stalled`。没有任务时的沉默是正常状态，不应制造告警。

### 7. 保留诊断终端

聊天活动流不会尝试解析原始 PTY 内容，也不会从 ANSI 字符流推断自然语言回复。原因是：

- CLI 可能包含交互式提示或 TUI。
- 原始输出不一定能可靠拆成聊天消息。
- 解析 PTY 会增加泄漏 Agent 内部内容的风险。

完整终端能力继续作为诊断和高级操作入口保留。

## API 新增字段

team-list payload 增加以下 snake_case 字段：

```text
activity_state
last_activity_at
last_activity_kind
activity_reason_code
```

它们是附加字段，不替换已有的：

```text
status
pending_task_count
last_pty_line
```

## 测试覆盖

新增或扩展的测试覆盖：

- 活动接口的真实 HTTP、SQLite 和鉴权链路。
- Agent 间正文、report 和 artifacts 不出现在原始 HTTP 响应中。
- dispatch 状态更新可以通过增量轮询再次返回。
- 活跃度分类的时间边界。
- 新任务注入覆盖旧 status 的时间优先级。
- 真实 PTY 输出使 Member 进入 active。
- 无 live run 时进入 offline。
- 无 pending task 时不会进入 possibly_stalled。
- Console 消息、派发卡片、发送输入和空状态。
- Console 与诊断终端之间的切换。
- Agent 活跃度展示和保守文案。

最终验证结果：

```text
pnpm check  通过
pnpm build  通过
pnpm test   848 / 850 通过
```

剩余两个失败是当前环境中可在未修改基线复现的真实 PTY 超时：

- `tests/server/terminal-ws.test.ts`
  - binary stdin WebSocket 用例超时。
- `tests/server/terminal-mirror.test.ts`
  - PTY transcript 不写入 SQLite 的用例超时。

本分支新增的聊天活动、脱敏、活跃度和 UI 测试均通过。

## 已知限制

### 活跃度不是绝对的“正在思考”证明

系统只能根据可观察信号判断活动，无法直接知道模型是否正在远端推理。`quiet` 和 `possibly_stalled` 应被理解为提示，而不是确定结论。

### PTY 和 stdin 活动时间只保存在内存

进程重启后，这两类瞬时信号会丢失。SQLite 中的 status、report 和 run 数据仍可用于保守恢复。

### 活动流目前使用轮询

前端使用增量轮询获取活动，不是 WebSocket 推送，因此可能存在短暂延迟。

### Orchestrator 自然语言回复不进入活动流

为了不解析或复制原始 PTY 内容，Orchestrator 的非结构化回复仍需在诊断终端查看。

## 已暂停的 UI 重构

用户已指出当前 Console v1 的视觉和信息架构质量不足，主要问题是：

- 聊天/Orchestrator 应位于工作区正中间并占据主要画面。
- Agent 状态只能作为辅助侧栏，不能挤压主聊天区域或抢占视觉层级。
- 公共状态与活跃度状态的展示过于相似，多个 pill 并排导致含义不清。
- 相比原版，状态、任务数量和最后活动原因不够容易扫描。

后续重构建议：

1. 把聊天区域设计为中央主舞台，恢复原 OrchestratorPane 的主视觉地位。
2. 将 Agent 监控改为窄侧栏、抽屉或可折叠区域。
3. 每个 Agent 使用一个主状态表达，活跃度通过信号点和次要说明呈现。
4. 明确区分协议状态与观测状态，但避免同时堆叠两个相似彩色标签。
5. 在窄屏中让监控区下移或折叠，保证输入框和消息流始终是主要内容。

这部分按照用户要求已经暂停，当前分支保留的是 Console v1，不应将现有视觉布局视为最终设计。

## 未来同步上游时的迁移顺序

上游源码更新后，建议按以下顺序迁移：

1. 先迁移后端活动投影、脱敏 serializer 和只读 API。
2. 迁移活跃度 tracker、classifier 和 team-list 附加字段。
3. 运行 HTTP、SQLite、PTY 和 team CLI 集成测试。
4. 再迁移 Console 数据 hooks 和 API 类型。
5. 最后根据新版 WorkspaceDetail 布局重新实现中央聊天主舞台，不建议机械复制当前 Console v1 布局。
