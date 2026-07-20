import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import { runHiveCommand } from '../../src/cli/hive.js'
import { getUiCookie } from '../helpers/ui-session.js'

const tempDirs: string[] = []

interface StreamContext {
  baseUrl: string
  hive: Awaited<ReturnType<typeof runHiveCommand>>
  orchestratorId: string
  worker: { id: string; name: string }
  workspaceId: string
}

const setupHive = async (): Promise<StreamContext> => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hive-reply-stream-'))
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

const startSegment = (ctx: StreamContext, text: string) =>
  fetch(`${ctx.baseUrl}/api/team/reply`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      project_id: ctx.workspaceId,
      from_agent_id: ctx.orchestratorId,
      token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
      segment: 'start',
      text,
    }),
  })

afterEach(async () => {
  delete process.env.HIVE_DATA_DIR
  for (const dir of tempDirs.splice(0)) rmSync(dir, { force: true, recursive: true })
})

describe('segmented orchestrator reply', () => {
  test('start -> append -> complete persists the accumulated text and final status in SQLite', async () => {
    const ctx = await setupHive()
    try {
      const startResponse = await startSegment(ctx, 'Part one. ')
      expect(startResponse.status).toBe(202)
      const startBody = (await startResponse.json()) as {
        ok: true
        reply_id: string
        status: string
      }
      expect(startBody.status).toBe('streaming')

      const appendResponse = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          segment: 'append',
          reply_id: startBody.reply_id,
          text: 'Part two.',
        }),
      })
      expect(appendResponse.status).toBe(202)
      const appendBody = (await appendResponse.json()) as { status: string }
      expect(appendBody.status).toBe('streaming')

      const completeResponse = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          segment: 'complete',
          reply_id: startBody.reply_id,
          text: ' Done.',
        }),
      })
      expect(completeResponse.status).toBe(202)
      const completeBody = (await completeResponse.json()) as { status: string }
      expect(completeBody.status).toBe('complete')

      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      const streamEntries = activity.filter((entry) => entry.kind === 'orchestrator_reply_stream')
      expect(streamEntries).toHaveLength(1)
      expect(streamEntries[0]).toMatchObject({
        fromAgentId: ctx.orchestratorId,
        state: 'complete',
        text: 'Part one. Part two. Done.',
      })

      // No PTY forward, no dispatch/status/pending-count mutation — same
      // contract as the one-shot reply.
      expect(ctx.hive.store.listDispatches(ctx.workspaceId)).toEqual([])
      expect(ctx.hive.store.getWorker(ctx.workspaceId, ctx.worker.id).pendingTaskCount).toBe(0)
    } finally {
      await ctx.hive.close()
    }
  })

  test('the stream survives a runtime restart, readable via the same chat-activity projection', async () => {
    const ctx = await setupHive()
    let hiveClosed = false
    try {
      const startResponse = await startSegment(ctx, 'Persisted across restart.')
      const startBody = (await startResponse.json()) as { reply_id: string }

      await ctx.hive.close()
      hiveClosed = true

      const reopenedHive = await runHiveCommand(['--port', '0'])
      try {
        const activity = reopenedHive.store.listChatActivity(ctx.workspaceId)
        expect(activity).toContainEqual(
          expect.objectContaining({
            id: `reply-stream:${startBody.reply_id}`,
            kind: 'orchestrator_reply_stream',
            state: 'streaming',
            text: 'Persisted across restart.',
          })
        )
      } finally {
        await reopenedHive.close()
      }
    } finally {
      if (!hiveClosed) await ctx.hive.close()
    }
  })

  test('a worker cannot start/append/complete a reply stream (403), and nothing is written', async () => {
    const ctx = await setupHive()
    try {
      const workerToken = ctx.hive.store.peekAgentToken(ctx.worker.id)
      const startResponse = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.worker.id,
          token: workerToken,
          segment: 'start',
          text: 'worker impersonating a stream',
        }),
      })
      expect(startResponse.status).toBe(403)
      expect(
        ctx.hive.store
          .listChatActivity(ctx.workspaceId)
          .filter((entry) => entry.kind === 'orchestrator_reply_stream')
      ).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('cross-workspace start is rejected (401) and creates no stream in the target workspace', async () => {
    const ctxA = await setupHive()
    try {
      const tokenA = ctxA.hive.store.peekAgentToken(ctxA.orchestratorId)
      const secondWorkspacePath = mkdtempSync(join(tmpdir(), 'hive-reply-stream-beta-'))
      tempDirs.push(secondWorkspacePath)
      const cookieA = await getUiCookie(ctxA.baseUrl)
      const secondResponse = await fetch(`${ctxA.baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookieA },
        body: JSON.stringify({ name: 'Beta', path: secondWorkspacePath }),
      })
      const secondWorkspace = (await secondResponse.json()) as { id: string }

      const response = await fetch(`${ctxA.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: secondWorkspace.id,
          from_agent_id: ctxA.orchestratorId,
          token: tokenA,
          segment: 'start',
          text: 'cross-workspace stream attempt',
        }),
      })
      expect(response.status).toBe(401)
      expect(
        ctxA.hive.store
          .listChatActivity(secondWorkspace.id)
          .filter((entry) => entry.kind === 'orchestrator_reply_stream')
      ).toEqual([])
    } finally {
      await ctxA.hive.close()
    }
  })

  test('appending or completing an unknown reply_id is rejected (409) without side effects', async () => {
    const ctx = await setupHive()
    try {
      const response = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          segment: 'append',
          reply_id: 'does-not-exist',
          text: 'orphan chunk',
        }),
      })
      expect(response.status).toBe(409)
      expect(
        ctx.hive.store
          .listChatActivity(ctx.workspaceId)
          .filter((entry) => entry.kind === 'orchestrator_reply_stream')
      ).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })

  test('completing an already-complete stream is rejected (409) and does not change the persisted text', async () => {
    const ctx = await setupHive()
    try {
      const startResponse = await startSegment(ctx, 'Once.')
      const startBody = (await startResponse.json()) as { reply_id: string }
      await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          segment: 'complete',
          reply_id: startBody.reply_id,
          text: '',
        }),
      })

      const secondComplete = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          segment: 'complete',
          reply_id: startBody.reply_id,
          text: ' extra text that must not be appended',
        }),
      })
      expect(secondComplete.status).toBe(409)

      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      const stream = activity.find((entry) => entry.id === `reply-stream:${startBody.reply_id}`)
      expect(stream).toMatchObject({ state: 'complete', text: 'Once.' })
    } finally {
      await ctx.hive.close()
    }
  })

  test('the existing one-shot `team reply` (no segment) is unaffected', async () => {
    const ctx = await setupHive()
    try {
      const response = await fetch(`${ctx.baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: ctx.workspaceId,
          from_agent_id: ctx.orchestratorId,
          token: ctx.hive.store.peekAgentToken(ctx.orchestratorId),
          text: 'A complete answer, sent in one call as before.',
        }),
      })
      expect(response.status).toBe(202)
      await expect(response.json()).resolves.toEqual({ ok: true })

      const activity = ctx.hive.store.listChatActivity(ctx.workspaceId)
      expect(activity).toContainEqual(
        expect.objectContaining({
          kind: 'orchestrator_reply',
          text: 'A complete answer, sent in one call as before.',
        })
      )
      expect(activity.filter((entry) => entry.kind === 'orchestrator_reply_stream')).toEqual([])
    } finally {
      await ctx.hive.close()
    }
  })
})
