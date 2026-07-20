import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import { runHiveCommand } from '../../src/cli/hive.js'

const tempDirs: string[] = []

const SECRET_DISPATCH_TEXT = 'SECRET-DISPATCH-INSTRUCTIONS-do-not-leak'
const SECRET_REPORT_TEXT = 'SECRET-REPORT-BODY-do-not-leak'
const SECRET_STATUS_TEXT = 'SECRET-STATUS-BODY-do-not-leak'
const VISIBLE_USER_TEXT = 'Ship the login page by Friday'
const VISIBLE_REPLY_TEXT = 'Done — the login page now ships behind a feature flag.'

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true })
  }
})

describe('chat activity redaction', () => {
  test('GET /api/ui/workspaces/:id/activity exposes user_input text but redacts agent-to-agent bodies', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-chat-activity-'))
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })
    tempDirs.push(dataDir)

    const idleScript = join(workspacePath, 'dummy-idle.js')
    writeFileSync(idleScript, 'process.stdin.resume()\n')

    process.env.HIVE_DATA_DIR = dataDir
    const hive = await runHiveCommand(['--port', '0'])

    try {
      const baseUrl = `http://127.0.0.1:${hive.port}`
      const sessionResponse = await fetch(`${baseUrl}/api/ui/session`)
      const cookie = sessionResponse.headers.get('set-cookie')
      if (!cookie) throw new Error('Expected UI session cookie')

      const workspaceResponse = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          autostart_orchestrator: false,
          name: 'Alpha',
          path: workspacePath,
        }),
      })
      expect(workspaceResponse.status).toBe(201)
      const workspace = (await workspaceResponse.json()) as { id: string }
      const orchestratorId = `${workspace.id}:orchestrator`

      const workerResponse = await fetch(`${baseUrl}/api/workspaces/${workspace.id}/workers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ autostart: false, name: 'Alice', role: 'coder' }),
      })
      expect(workerResponse.status).toBe(201)
      const worker = (await workerResponse.json()) as { id: string }

      for (const agentId of [orchestratorId, worker.id]) {
        const configResponse = await fetch(
          `${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/config`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie },
            body: JSON.stringify({
              command: '/bin/bash',
              args: ['-lc', `"${process.execPath}" "${idleScript}"`],
            }),
          }
        )
        expect(configResponse.status).toBe(204)
        const startResponse = await fetch(
          `${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/start`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie },
            body: JSON.stringify({ hive_port: String(hive.port) }),
          }
        )
        expect(startResponse.status).toBe(201)
      }

      // Human -> orchestrator chat message: this is the only body allowed to
      // stay legible in the activity feed.
      const userInputResponse = await fetch(
        `${baseUrl}/api/workspaces/${workspace.id}/user-input`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ text: VISIBLE_USER_TEXT }),
        }
      )
      expect(userInputResponse.status).toBe(202)

      // Orchestrator -> worker dispatch: instruction text must never reach the UI.
      const sendResponse = await fetch(`${baseUrl}/api/team/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: orchestratorId,
          token: hive.store.peekAgentToken(orchestratorId),
          to: 'Alice',
          text: SECRET_DISPATCH_TEXT,
        }),
      })
      expect(sendResponse.status).toBe(202)
      const sendBody = (await sendResponse.json()) as { dispatch_id: string }

      // Worker -> orchestrator status update: body must never reach the UI.
      const statusResponse = await fetch(`${baseUrl}/api/team/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: worker.id,
          token: hive.store.peekAgentToken(worker.id),
          result: SECRET_STATUS_TEXT,
        }),
      })
      expect(statusResponse.status).toBe(202)

      // Worker -> orchestrator report: report text and artifacts must never
      // reach the UI, only the resulting dispatch lifecycle state/time.
      const reportResponse = await fetch(`${baseUrl}/api/team/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: worker.id,
          token: hive.store.peekAgentToken(worker.id),
          result: SECRET_REPORT_TEXT,
          dispatch_id: sendBody.dispatch_id,
          artifacts: ['secret/path/should-not-leak.ts'],
        }),
      })
      expect(reportResponse.status).toBe(202)

      // Orchestrator -> user formal reply: this is the second (and only
      // other) body allowed to stay legible in the activity feed.
      const replyResponse = await fetch(`${baseUrl}/api/team/reply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: orchestratorId,
          token: hive.store.peekAgentToken(orchestratorId),
          text: VISIBLE_REPLY_TEXT,
        }),
      })
      expect(replyResponse.status).toBe(202)

      const activityResponse = await fetch(
        `${baseUrl}/api/ui/workspaces/${workspace.id}/activity`,
        { headers: { cookie } }
      )
      expect(activityResponse.status).toBe(200)
      const rawBody = await activityResponse.text()

      // Belt-and-suspenders: none of the secret agent-to-agent bodies appear
      // anywhere in the raw response text, regardless of field name.
      expect(rawBody).not.toContain(SECRET_DISPATCH_TEXT)
      expect(rawBody).not.toContain(SECRET_REPORT_TEXT)
      expect(rawBody).not.toContain(SECRET_STATUS_TEXT)
      expect(rawBody).not.toContain('secret/path/should-not-leak.ts')
      expect(rawBody).toContain(VISIBLE_USER_TEXT)
      expect(rawBody).toContain(VISIBLE_REPLY_TEXT)

      const activity = JSON.parse(rawBody) as Array<Record<string, unknown>>
      const userInputEntries = activity.filter((entry) => entry.kind === 'user_input')
      const replyEntries = activity.filter((entry) => entry.kind === 'orchestrator_reply')
      const dispatchEntries = activity.filter((entry) => entry.kind === 'dispatch')
      const statusEntries = activity.filter((entry) => entry.kind === 'agent_status')

      expect(userInputEntries).toHaveLength(1)
      expect(userInputEntries[0]).toMatchObject({
        text: VISIBLE_USER_TEXT,
        to_agent_id: orchestratorId,
      })

      expect(replyEntries).toHaveLength(1)
      expect(replyEntries[0]).toMatchObject({
        from_agent_id: orchestratorId,
        text: VISIBLE_REPLY_TEXT,
      })
      // No to_agent_id key on orchestrator_reply — it is a broadcast reply
      // to the chat, not a targeted agent-to-agent message.
      expect(Object.keys(replyEntries[0] ?? {})).not.toContain('to_agent_id')

      expect(dispatchEntries.length).toBeGreaterThan(0)
      for (const entry of dispatchEntries) {
        // No text/report_text/artifacts key at all — not merely null/empty —
        // so a future serializer bug that adds the key back is caught here.
        expect(Object.keys(entry)).not.toContain('text')
        expect(Object.keys(entry)).not.toContain('report_text')
        expect(Object.keys(entry)).not.toContain('artifacts')
      }
      expect(dispatchEntries).toContainEqual(
        expect.objectContaining({
          id: `dispatch:${sendBody.dispatch_id}`,
          from_agent_id: orchestratorId,
          to_agent_id: worker.id,
          state: 'reported',
        })
      )

      expect(statusEntries).toHaveLength(1)
      expect(Object.keys(statusEntries[0] ?? {})).not.toContain('text')
      expect(statusEntries[0]).toMatchObject({ from_agent_id: worker.id, kind: 'agent_status' })

      const anonymousResponse = await fetch(`${baseUrl}/api/ui/workspaces/${workspace.id}/activity`)
      expect(anonymousResponse.status).toBe(403)
    } finally {
      await hive.close()
      delete process.env.HIVE_DATA_DIR
    }
  })

  test('incremental polling with `since` still surfaces a later dispatch state change', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-chat-activity-since-'))
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })
    tempDirs.push(dataDir)

    const idleScript = join(workspacePath, 'dummy-idle.js')
    writeFileSync(idleScript, 'process.stdin.resume()\n')

    process.env.HIVE_DATA_DIR = dataDir
    const hive = await runHiveCommand(['--port', '0'])

    try {
      const baseUrl = `http://127.0.0.1:${hive.port}`
      const sessionResponse = await fetch(`${baseUrl}/api/ui/session`)
      const cookie = sessionResponse.headers.get('set-cookie')
      if (!cookie) throw new Error('Expected UI session cookie')

      const workspaceResponse = await fetch(`${baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          autostart_orchestrator: false,
          name: 'Alpha',
          path: workspacePath,
        }),
      })
      expect(workspaceResponse.status).toBe(201)
      const workspace = (await workspaceResponse.json()) as { id: string }
      const orchestratorId = `${workspace.id}:orchestrator`

      const workerResponse = await fetch(`${baseUrl}/api/workspaces/${workspace.id}/workers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ autostart: false, name: 'Alice', role: 'coder' }),
      })
      expect(workerResponse.status).toBe(201)
      const worker = (await workerResponse.json()) as { id: string }

      for (const agentId of [orchestratorId, worker.id]) {
        const configResponse = await fetch(
          `${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/config`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie },
            body: JSON.stringify({
              command: '/bin/bash',
              args: ['-lc', `"${process.execPath}" "${idleScript}"`],
            }),
          }
        )
        expect(configResponse.status).toBe(204)
        const startResponse = await fetch(
          `${baseUrl}/api/workspaces/${workspace.id}/agents/${agentId}/start`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie },
            body: JSON.stringify({ hive_port: String(hive.port) }),
          }
        )
        expect(startResponse.status).toBe(201)
      }

      const sendResponse = await fetch(`${baseUrl}/api/team/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: orchestratorId,
          token: hive.store.peekAgentToken(orchestratorId),
          to: 'Alice',
          text: SECRET_DISPATCH_TEXT,
        }),
      })
      expect(sendResponse.status).toBe(202)
      const sendBody = (await sendResponse.json()) as { dispatch_id: string }

      const firstActivityResponse = await fetch(
        `${baseUrl}/api/ui/workspaces/${workspace.id}/activity`,
        { headers: { cookie } }
      )
      expect(firstActivityResponse.status).toBe(200)
      const firstActivity = (await firstActivityResponse.json()) as Array<Record<string, unknown>>
      const firstDispatchEntry = firstActivity.find(
        (entry) => entry.id === `dispatch:${sendBody.dispatch_id}`
      )
      if (!firstDispatchEntry) throw new Error('Expected initial dispatch entry')
      expect(firstDispatchEntry.state).toBe('submitted')
      const cursor = firstDispatchEntry.updated_at as number

      // Report closes the dispatch — created_at is unchanged, only
      // delivered/submitted/reported_at move. A cursor and filter based on
      // created_at alone would miss this update entirely.
      const reportResponse = await fetch(`${baseUrl}/api/team/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          project_id: workspace.id,
          from_agent_id: worker.id,
          token: hive.store.peekAgentToken(worker.id),
          result: SECRET_REPORT_TEXT,
          dispatch_id: sendBody.dispatch_id,
          artifacts: [],
        }),
      })
      expect(reportResponse.status).toBe(202)

      const incrementalResponse = await fetch(
        `${baseUrl}/api/ui/workspaces/${workspace.id}/activity?since=${cursor}`,
        { headers: { cookie } }
      )
      expect(incrementalResponse.status).toBe(200)
      const incrementalActivity = (await incrementalResponse.json()) as Array<
        Record<string, unknown>
      >
      const updatedDispatchEntry = incrementalActivity.find(
        (entry) => entry.id === `dispatch:${sendBody.dispatch_id}`
      )
      expect(updatedDispatchEntry).toMatchObject({
        id: `dispatch:${sendBody.dispatch_id}`,
        state: 'reported',
      })
    } finally {
      await hive.close()
      delete process.env.HIVE_DATA_DIR
    }
  })
})
