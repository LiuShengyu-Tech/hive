import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import { runHiveCommand } from '../../src/cli/hive.js'
import { getUiCookie } from '../helpers/ui-session.js'

const tempDirs: string[] = []

interface ProgressContext {
  baseUrl: string
  hive: Awaited<ReturnType<typeof runHiveCommand>>
  orchestratorId: string
  worker: { id: string; name: string }
  workspaceId: string
}

const setupHive = async (): Promise<ProgressContext> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hive-progress-'))
  const workspacePath = join(dataDir, 'workspace')
  mkdirSync(workspacePath, { recursive: true })
  tempDirs.push(dataDir)
  const passiveScript = join(workspacePath, 'passive.js')
  writeFileSync(passiveScript, "process.stdin.setEncoding('utf8'); process.stdin.resume();\n")

  process.env.HIVE_DATA_DIR = dataDir
  const hive = await runHiveCommand(['--port', '0'])
  const baseUrl = `http://127.0.0.1:${hive.port}`
  const uiCookie = await getUiCookie(baseUrl)

  const workspaceResponse = await fetch(`${baseUrl}/api/workspaces`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: uiCookie },
    body: JSON.stringify({ autostart_orchestrator: false, name: 'Alpha', path: workspacePath }),
  })
  const workspace = (await workspaceResponse.json()) as { id: string }
  const orchestratorId = `${workspace.id}:orchestrator`

  const workerResponse = await fetch(`${baseUrl}/api/workspaces/${workspace.id}/workers`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: uiCookie },
    body: JSON.stringify({ name: 'Alice', role: 'coder' }),
  })
  const worker = (await workerResponse.json()) as { id: string; name: string }

  for (const agentId of [orchestratorId, worker.id]) {
    await fetch(`${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: uiCookie },
      body: JSON.stringify({
        command: '/bin/bash',
        args: ['-lc', `"${process.execPath}" "${passiveScript}"`],
      }),
    })
    await fetch(`${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: uiCookie },
      body: JSON.stringify({ hive_port: String(hive.port) }),
    })
  }

  return { baseUrl, hive, orchestratorId, worker, workspaceId: workspace.id }
}

const publish = (ctx: ProgressContext, label: unknown, fromAgentId = ctx.orchestratorId) =>
  fetch(`${ctx.baseUrl}/api/team/progress`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      project_id: ctx.workspaceId,
      from_agent_id: fromAgentId,
      token: ctx.hive.store.peekAgentToken(fromAgentId),
      label,
    }),
  })

afterEach(async () => {
  delete process.env.HIVE_DATA_DIR
  for (const dir of tempDirs.splice(0)) rmSync(dir, { force: true, recursive: true })
})

describe('team progress (public coordination-progress)', () => {
  test('publishes a progress event, readable via the chat-activity projection', async () => {
    const ctx = await setupHive()
    try {
      const response = await publish(ctx, 'Analyzing the request')
      expect(response.status).toBe(202)
      const body = (await response.json()) as { created_at: number; id: string; ok: true }
      expect(body.ok).toBe(true)
      expect(typeof body.id).toBe('string')
      expect(typeof body.created_at).toBe('number')

      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      expect(activity).toContainEqual(
        expect.objectContaining({
          fromAgentId: ctx.orchestratorId,
          id: `progress:${body.id}`,
          kind: 'orchestrator_progress',
          text: 'Analyzing the request',
        })
      )
    } finally {
      await ctx.hive.close()
    }
  })

  test('does not touch dispatch/pending-count/PTY state — a pure SQLite write', async () => {
    const ctx = await setupHive()
    try {
      const before = ctx.hive.store.getWorker(ctx.workspaceId, ctx.worker.id)
      await publish(ctx, 'Dispatched to Alice')
      expect(ctx.hive.store.getWorker(ctx.workspaceId, ctx.worker.id)).toEqual(before)
      expect(ctx.hive.store.listDispatches(ctx.workspaceId)).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('a worker cannot publish progress (403), and nothing is written', async () => {
    const ctx = await setupHive()
    try {
      const response = await publish(ctx, 'worker trying to fake progress', ctx.worker.id)
      expect(response.status).toBe(403)
      const body = await response.text()
      expect(body).toContain("Role 'coder' is not allowed to run team progress")
      expect(
        ctx.hive.store
          .listChatActivity(ctx.workspaceId)
          .filter((entry) => entry.kind === 'orchestrator_progress')
      ).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('cross-workspace publish is rejected (401) and creates no event in the target workspace', async () => {
    const ctxA = await setupHive()
    try {
      const cookieA = await getUiCookie(ctxA.baseUrl)
      const secondWorkspacePath = mkdtempSync(join(tmpdir(), 'hive-progress-beta-'))
      tempDirs.push(secondWorkspacePath)
      const secondResponse = await fetch(`${ctxA.baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookieA },
        body: JSON.stringify({ name: 'Beta', path: secondWorkspacePath }),
      })
      const secondWorkspace = (await secondResponse.json()) as { id: string }

      const response = await fetch(`${ctxA.baseUrl}/api/team/progress`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: secondWorkspace.id,
          from_agent_id: ctxA.orchestratorId,
          token: ctxA.hive.store.peekAgentToken(ctxA.orchestratorId),
          label: 'cross-workspace progress attempt',
        }),
      })
      expect(response.status).toBe(401)
      expect(
        ctxA.hive.store
          .listChatActivity(secondWorkspace.id)
          .filter((entry) => entry.kind === 'orchestrator_progress')
      ).toEqual([])
    } finally {
      await ctxA.hive.close()
    }
  })

  test('an empty, whitespace-only, or multi-line label is rejected (400) and writes nothing', async () => {
    const ctx = await setupHive()
    try {
      for (const label of [
        '',
        '   ',
        '\n\t',
        'first line\nsecond line',
        'first line\rsecond line',
      ]) {
        const response = await publish(ctx, label)
        expect(response.status).toBe(400)
      }
      expect(
        ctx.hive.store
          .listChatActivity(ctx.workspaceId)
          .filter((entry) => entry.kind === 'orchestrator_progress')
      ).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('an overlong label is rejected (400) and writes nothing', async () => {
    const ctx = await setupHive()
    try {
      const response = await publish(ctx, 'x'.repeat(241))
      expect(response.status).toBe(400)
      expect(
        ctx.hive.store
          .listChatActivity(ctx.workspaceId)
          .filter((entry) => entry.kind === 'orchestrator_progress')
      ).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('a label is trimmed before being stored', async () => {
    const ctx = await setupHive()
    try {
      const response = await publish(ctx, '  Waiting on verification  ')
      expect(response.status).toBe(202)
      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      expect(activity).toContainEqual(
        expect.objectContaining({ kind: 'orchestrator_progress', text: 'Waiting on verification' })
      )
    } finally {
      await ctx.hive.close()
    }
  })

  test('progress events survive a runtime restart, readable via the same chat-activity projection', async () => {
    const ctx = await setupHive()
    let hiveClosed = false
    try {
      const response = await publish(ctx, 'Persisted across restart')
      const body = (await response.json()) as { id: string }

      await ctx.hive.close()
      hiveClosed = true

      const reopenedHive = await runHiveCommand(['--port', '0'])
      try {
        const activity = reopenedHive.store.listChatActivity(ctx.workspaceId)
        expect(activity).toContainEqual(
          expect.objectContaining({
            id: `progress:${body.id}`,
            kind: 'orchestrator_progress',
            text: 'Persisted across restart',
          })
        )
      } finally {
        await reopenedHive.close()
      }
    } finally {
      if (!hiveClosed) await ctx.hive.close()
    }
  })

  test('never changes idle/working/stopped or pending-task-count (worker snapshot untouched by publishing many events)', async () => {
    const ctx = await setupHive()
    try {
      const before = ctx.hive.store.getWorker(ctx.workspaceId, ctx.worker.id)
      await publish(ctx, 'Analyzing the request')
      await publish(ctx, 'Dispatched to Alice')
      await publish(ctx, 'Waiting on verification')
      await publish(ctx, 'Summarizing the answer')
      expect(ctx.hive.store.getWorker(ctx.workspaceId, ctx.worker.id)).toEqual(before)
    } finally {
      await ctx.hive.close()
    }
  })

  test('GET /api/ui/workspaces/:id/activity serves the progress event with only id/from_agent_id/kind/created_at/label', async () => {
    const ctx = await setupHive()
    try {
      const publishResponse = await publish(ctx, 'Analyzing the request')
      const publishBody = (await publishResponse.json()) as { id: string }
      const uiCookie = await getUiCookie(ctx.baseUrl)

      const historyResponse = await fetch(
        `${ctx.baseUrl}/api/ui/workspaces/${ctx.workspaceId}/activity`,
        { headers: { cookie: uiCookie } }
      )
      expect(historyResponse.status).toBe(200)
      const history = (await historyResponse.json()) as Array<Record<string, unknown>>
      const entry = history.find((item) => item.id === `progress:${publishBody.id}`)
      expect(entry).toBeDefined()
      expect(entry).toMatchObject({
        from_agent_id: ctx.orchestratorId,
        kind: 'orchestrator_progress',
        label: 'Analyzing the request',
      })
      expect(Object.keys(entry ?? {}).sort()).toEqual(
        ['created_at', 'from_agent_id', 'id', 'kind', 'label'].sort()
      )
    } finally {
      await ctx.hive.close()
    }
  })

  test('the existing reply and reply-stream endpoints are unaffected by the new progress route', async () => {
    const ctx = await setupHive()
    try {
      await publish(ctx, 'Analyzing the request')
      const replyResponse = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          text: 'Formal answer, unaffected by progress events.',
        }),
      })
      expect(replyResponse.status).toBe(202)
      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      expect(activity).toContainEqual(
        expect.objectContaining({
          kind: 'orchestrator_reply',
          text: 'Formal answer, unaffected by progress events.',
        })
      )
      expect(activity.filter((entry) => entry.kind === 'orchestrator_progress')).toHaveLength(1)
    } finally {
      await ctx.hive.close()
    }
  })
})
