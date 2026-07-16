import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import { enrichTeamList } from '../../src/server/team-list-enrichment.js'
import { serializeTeamListItem } from '../../src/server/team-list-serializer.js'
import { startTestServer } from '../helpers/test-server.js'
import { getUiCookie } from '../helpers/ui-session.js'

const tempDirs: string[] = []

const waitFor = async (
  assertion: () => void | Promise<void>,
  timeoutMs = 5000,
  intervalMs = 25
) => {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() <= deadline) {
    try {
      await assertion()
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
  }
  throw lastError
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { force: true, recursive: true })
})

interface TeamMemberPayload {
  activity_reason_code: string
  activity_state: string
  id: string
  last_activity_at: number | null
  last_activity_kind: string | null
  pending_task_count: number
}

const fetchTeam = async (
  baseUrl: string,
  cookie: string,
  workspaceId: string
): Promise<TeamMemberPayload[]> => {
  const response = await fetch(`${baseUrl}/api/ui/workspaces/${workspaceId}/team`, {
    headers: { cookie },
  })
  if (response.status !== 200) {
    throw new Error(`team list returned ${response.status}`)
  }
  return (await response.json()) as TeamMemberPayload[]
}

const setUpWorkspaceWithWorker = async (
  server: Awaited<ReturnType<typeof startTestServer>>,
  cookie: string,
  workspacePath: string,
  script: string
) => {
  const workspaceResponse = await fetch(`${server.baseUrl}/api/workspaces`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ autostart_orchestrator: false, name: 'Alpha', path: workspacePath }),
  })
  expect(workspaceResponse.status).toBe(201)
  const workspace = (await workspaceResponse.json()) as { id: string }

  const workerResponse = await fetch(`${server.baseUrl}/api/workspaces/${workspace.id}/workers`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'Alice', role: 'coder' }),
  })
  expect(workerResponse.status).toBe(201)
  const worker = (await workerResponse.json()) as { id: string }

  const configResponse = await fetch(
    `${server.baseUrl}/api/workspaces/${workspace.id}/agents/${worker.id}/config`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ command: process.execPath, args: [script] }),
    }
  )
  expect(configResponse.status).toBe(204)

  return { workspace, worker }
}

describe('team activity_state', () => {
  test('real PTY output on a pending dispatch classifies the worker as active', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-activity-active-'))
    tempDirs.push(dataDir)
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })
    const script = join(workspacePath, 'chatty.js')
    writeFileSync(
      script,
      ["console.log('booting')", 'setInterval(() => console.log("tick"), 50)'].join('\n')
    )

    const server = await startTestServer({ dataDir })
    try {
      const cookie = await getUiCookie(server.baseUrl)
      const { workspace, worker } = await setUpWorkspaceWithWorker(
        server,
        cookie,
        workspacePath,
        script
      )

      const port = server.baseUrl.split(':').at(-1)
      const startResponse = await fetch(
        `${server.baseUrl}/api/workspaces/${workspace.id}/agents/${worker.id}/start`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ hive_port: port }),
        }
      )
      expect(startResponse.status).toBe(201)

      // Give the worker a pending dispatch — without one, activity is always
      // "waiting", by design, never "active".
      server.store.dispatchTask(workspace.id, worker.id, 'do something')

      await waitFor(async () => {
        const team = await fetchTeam(server.baseUrl, cookie, workspace.id)
        const member = team.find((item) => item.id === worker.id)
        expect(member?.activity_state).toBe('active')
        expect(member?.activity_reason_code).toBe('recent_output')
        expect(member?.last_activity_kind).toBe('pty_output')
      })
    } finally {
      await server.close()
    }
  }, 15000)

  test('a worker with no live run is offline', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-activity-offline-'))
    tempDirs.push(dataDir)
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })

    const server = await startTestServer({ dataDir })
    try {
      const cookie = await getUiCookie(server.baseUrl)
      const workspaceResponse = await fetch(`${server.baseUrl}/api/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ autostart_orchestrator: false, name: 'Alpha', path: workspacePath }),
      })
      const workspace = (await workspaceResponse.json()) as { id: string }
      const workerResponse = await fetch(
        `${server.baseUrl}/api/workspaces/${workspace.id}/workers`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ name: 'Bob', role: 'coder' }),
        }
      )
      const worker = (await workerResponse.json()) as { id: string }

      const team = await fetchTeam(server.baseUrl, cookie, workspace.id)
      const member = team.find((item) => item.id === worker.id)
      expect(member?.activity_state).toBe('offline')
      expect(member?.activity_reason_code).toBe('pty_not_running')
      expect(member?.last_activity_at).toBeNull()
    } finally {
      await server.close()
    }
  })

  test('a live run with no pending task is waiting, never possibly_stalled, even long after start', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-activity-waiting-'))
    tempDirs.push(dataDir)
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })
    const script = join(workspacePath, 'idle.js')
    writeFileSync(script, 'process.stdin.resume()\n')

    const server = await startTestServer({ dataDir })
    try {
      const cookie = await getUiCookie(server.baseUrl)
      const { workspace, worker } = await setUpWorkspaceWithWorker(
        server,
        cookie,
        workspacePath,
        script
      )
      const port = server.baseUrl.split(':').at(-1)
      const startResponse = await fetch(
        `${server.baseUrl}/api/workspaces/${workspace.id}/agents/${worker.id}/start`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ hive_port: port }),
        }
      )
      expect(startResponse.status).toBe(201)

      await waitFor(async () => {
        const team = await fetchTeam(server.baseUrl, cookie, workspace.id)
        const member = team.find((item) => item.id === worker.id)
        expect(member?.activity_state).toBe('waiting')
        expect(member?.activity_reason_code).toBe('no_pending_task')
      })

      // Classify against an instant 12 minutes in the future — an injected
      // `now`, not a real sleep — to prove "no pending task" stays "waiting"
      // no matter how long is elapsed, instead of escalating to stalled.
      const farFutureMs = Date.now() + 12 * 60 * 1000
      const [enriched] = enrichTeamList(
        workspace.id,
        server.store,
        server.store.listWorkers(workspace.id),
        farFutureMs
      )
      expect(enriched).toBeDefined()
      if (!enriched) throw new Error('expected enriched worker')
      const payload = serializeTeamListItem(enriched)
      expect(payload.activity_state).toBe('waiting')
      expect(payload.activity_reason_code).toBe('no_pending_task')
    } finally {
      await server.close()
    }
  }, 15000)

  test('a stale signal on a pending dispatch classifies as possibly_stalled when `now` is injected far ahead', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'hive-activity-stalled-'))
    tempDirs.push(dataDir)
    const workspacePath = join(dataDir, 'workspace')
    mkdirSync(workspacePath, { recursive: true })
    const script = join(workspacePath, 'idle.js')
    writeFileSync(script, 'process.stdin.resume()\n')

    const server = await startTestServer({ dataDir })
    try {
      const cookie = await getUiCookie(server.baseUrl)
      const { workspace, worker } = await setUpWorkspaceWithWorker(
        server,
        cookie,
        workspacePath,
        script
      )
      const port = server.baseUrl.split(':').at(-1)
      const startResponse = await fetch(
        `${server.baseUrl}/api/workspaces/${workspace.id}/agents/${worker.id}/start`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ hive_port: port }),
        }
      )
      expect(startResponse.status).toBe(201)

      // Wait for the run-start signal to actually land before giving it a
      // pending dispatch, then classify far in the future — no real sleep.
      await waitFor(async () => {
        const team = await fetchTeam(server.baseUrl, cookie, workspace.id)
        const member = team.find((item) => item.id === worker.id)
        expect(member?.last_activity_kind).toBe('run_started')
      })
      server.store.dispatchTask(workspace.id, worker.id, 'do something')

      const farFutureMs = Date.now() + 11 * 60 * 1000
      const [enriched] = enrichTeamList(
        workspace.id,
        server.store,
        server.store.listWorkers(workspace.id),
        farFutureMs
      )
      expect(enriched).toBeDefined()
      if (!enriched) throw new Error('expected enriched worker')
      const payload = serializeTeamListItem(enriched)
      expect(payload.activity_state).toBe('possibly_stalled')
      expect(payload.activity_reason_code).toBe('possibly_stalled_since_last_activity')
    } finally {
      await server.close()
    }
  }, 15000)
})
