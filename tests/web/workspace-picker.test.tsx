// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { FsBrowseResponse, FsProbeResponse, PickFolderResponse } from '../../web/src/api.js'
import { AddWorkspaceDialog } from '../../web/src/workspace/AddWorkspaceDialog.js'

/**
 * Pure-UI tests for the Add Workspace flow. `fetch` is stubbed with a small
 * in-memory directory tree — no real server. The **default** flow is the
 * in-app 3-pane browser; the native OS picker is opt-in only, reached via
 * the "Use system folder picker" button.
 */

const ROOT = '/sandbox'
const ALPHA = `${ROOT}/alpha`
const BETA = `${ROOT}/beta`
const BETA_CHILD = `${BETA}/child`

const commandPresets = [
  { args: [], available: true, command: 'claude', display_name: 'Claude Code (CC)', id: 'claude' },
  { args: [], available: true, command: 'codex', display_name: 'Codex', id: 'codex' },
]

const browseFixtures: Record<string, FsBrowseResponse> = {
  [ROOT]: {
    current_path: ROOT,
    root_path: ROOT,
    parent_path: null,
    entries: [
      { is_dir: true, is_git_repository: true, name: 'alpha', path: ALPHA },
      { is_dir: true, is_git_repository: false, name: 'beta', path: BETA },
    ],
    error: null,
    ok: true,
  },
  [ALPHA]: {
    current_path: ALPHA,
    root_path: ROOT,
    parent_path: ROOT,
    entries: [],
    error: null,
    ok: true,
  },
  [BETA]: {
    current_path: BETA,
    root_path: ROOT,
    parent_path: ROOT,
    entries: [{ is_dir: true, is_git_repository: false, name: 'child', path: BETA_CHILD }],
    error: null,
    ok: true,
  },
  [BETA_CHILD]: {
    current_path: BETA_CHILD,
    root_path: ROOT,
    parent_path: BETA,
    entries: [],
    error: null,
    ok: true,
  },
}

const probeFor = (path: string): FsProbeResponse => ({
  current_branch: path === ALPHA ? 'main' : null,
  exists: true,
  is_dir: true,
  is_git_repository: path === ALPHA,
  ok: true,
  path,
  suggested_name: path.split('/').filter(Boolean).pop() ?? '',
})

const json = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => body,
  }) as Response

type PickHandler = () => PickFolderResponse

const stubFetch = (
  pick: PickHandler = () => ({
    canceled: true,
    error: null,
    path: null,
    probe: null,
    supported: true,
  })
) => {
  const calls: Array<{ method: string; url: string }> = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const u = new URL(url, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    calls.push({ method, url: u.pathname + u.search })
    if (u.pathname === '/api/fs/pick-folder' && method === 'POST') {
      return json(pick())
    }
    if (u.pathname === '/api/fs/browse') {
      const path = u.searchParams.get('path') || ROOT
      return json(
        browseFixtures[path] ?? {
          current_path: path,
          root_path: ROOT,
          parent_path: ROOT,
          entries: [],
          error: 'not found',
          ok: false,
        }
      )
    }
    if (u.pathname === '/api/fs/probe') {
      const path = u.searchParams.get('path') ?? ''
      return json(probeFor(path))
    }
    if (u.pathname === '/api/settings/command-presets') {
      return json(commandPresets)
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`)
  })
  return calls
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AddWorkspaceDialog — in-app 3-pane browser is the default flow', () => {
  test('opens the in-app browser immediately and never calls pick-folder on its own', async () => {
    const calls = stubFetch()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    const dialog = await screen.findByTestId('add-workspace-dialog')
    expect(within(dialog).getByTestId('fs-tree-nav')).toBeInTheDocument()
    expect(within(dialog).getByTestId('fs-entry-list')).toBeInTheDocument()
    expect(within(dialog).getByTestId('fs-selection-preview')).toBeInTheDocument()
    expect(await within(dialog).findByTestId('fs-entry-alpha')).toBeInTheDocument()

    expect(screen.queryByTestId('confirm-workspace-dialog')).toBeNull()
    expect(calls).not.toContainEqual({ method: 'POST', url: '/api/fs/pick-folder' })
  })

  test('left-column tree navigation changes the middle-column directory listing', async () => {
    stubFetch()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('fs-entry-alpha')
    // Root's children are lazily loaded into the tree once the browser opens.
    const betaNode = await screen.findByTestId(`fs-tree-node-${BETA}`)
    fireEvent.click(betaNode)

    await waitFor(() => {
      expect(screen.getByTestId('fs-entry-child')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('fs-entry-alpha')).toBeNull()
    const breadcrumb = screen.getByTestId('fs-breadcrumb')
    expect(within(breadcrumb).getByText('beta')).toBeInTheDocument()
  })

  test('selecting a directory in the middle pane fills the right column and creates', async () => {
    stubFetch()
    const onCreate = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={onCreate} />)

    const entry = await screen.findByTestId('fs-entry-alpha')
    fireEvent.click(entry)

    await waitFor(() => {
      expect(screen.getByTestId('fs-preview-path')).toHaveTextContent(ALPHA)
    })
    expect((screen.getByTestId('fs-preview-name-input') as HTMLInputElement).value).toBe('alpha')
    expect(screen.getByTestId('fs-preview-git-badge')).toHaveTextContent('main')

    fireEvent.change(screen.getByTestId('fs-preview-name-input'), { target: { value: 'Alpha' } })
    fireEvent.click(screen.getByTestId('add-workspace-create'))

    expect(onCreate).toHaveBeenCalledWith({
      commandPresetId: 'claude',
      name: 'Alpha',
      path: ALPHA,
    })
  })

  test('manual absolute path (Advanced: paste path) overrides the browsed selection on create', async () => {
    stubFetch()
    const onCreate = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={onCreate} />)

    fireEvent.click(await screen.findByTestId('fs-entry-alpha'))
    await waitFor(() => expect(screen.getByTestId('fs-preview-path')).toHaveTextContent(ALPHA))

    fireEvent.click(screen.getByText('Advanced: paste path'))
    fireEvent.change(screen.getByTestId('fs-manual-path'), {
      target: { value: '/elsewhere/manual-project' },
    })
    fireEvent.click(screen.getByTestId('add-workspace-create'))

    expect(onCreate).toHaveBeenCalledWith({
      commandPresetId: 'claude',
      name: 'alpha',
      path: '/elsewhere/manual-project',
    })
  })

  test('Cancel closes the whole Add Workspace flow', async () => {
    stubFetch()
    const onClose = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={onClose} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onClose).toHaveBeenCalled()
    expect(screen.queryByTestId('add-workspace-dialog')).toBeNull()
  })
})

describe('AddWorkspaceDialog — narrow-screen structure', () => {
  test('the 3-pane container carries stacked-by-default responsive classes and reading order', async () => {
    stubFetch()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    const dialog = await screen.findByTestId('add-workspace-dialog')
    const columns = within(dialog).getByTestId('fs-browse-columns')
    // `flex-col` (mobile default) plus an `sm:flex-row` override — narrow
    // viewports stack full-width instead of clipping fixed-width columns.
    expect(columns.className).toMatch(/\bflex-col\b/)
    expect(columns.className).toMatch(/\bsm:flex-row\b/)

    const tree = within(dialog).getByTestId('fs-tree-nav')
    const entries = within(dialog).getByTestId('fs-entry-list')
    const preview = within(dialog).getByTestId('fs-selection-preview')
    const position = (node: Element) => Array.from(columns.querySelectorAll('*')).indexOf(node)
    expect(position(tree)).toBeLessThan(position(entries))
    expect(position(entries)).toBeLessThan(position(preview))
  })
})

describe('AddWorkspaceDialog — system folder picker is opt-in only', () => {
  test('clicking the system-picker button shows a centered loading overlay while it is in flight', async () => {
    let resolvePick!: (value: PickFolderResponse) => void
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      const u = new URL(url, 'http://127.0.0.1')
      if (u.pathname === '/api/settings/command-presets') return json(commandPresets)
      if (u.pathname === '/api/fs/browse') {
        return json(browseFixtures[u.searchParams.get('path') || ROOT] ?? browseFixtures[ROOT])
      }
      if (u.pathname === '/api/fs/probe') return json(probeFor(u.searchParams.get('path') ?? ''))
      if (u.pathname === '/api/fs/pick-folder') {
        return json(
          await new Promise<PickFolderResponse>((resolve) => {
            resolvePick = resolve
          })
        )
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })

    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)
    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const picking = await screen.findByTestId('add-workspace-picking')
    expect(picking).toHaveClass('fixed', 'inset-0', 'items-center', 'justify-center')
    expect(within(picking).getByTestId('add-workspace-picking-panel')).toHaveTextContent(
      'Opening system folder picker'
    )

    resolvePick({ canceled: true, error: null, path: null, probe: null, supported: true })
  })

  test('the picker is only invoked after clicking "Use system folder picker"', async () => {
    const calls = stubFetch(() => ({
      canceled: false,
      error: null,
      path: ALPHA,
      probe: probeFor(ALPHA),
      supported: true,
    }))
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    expect(calls).not.toContainEqual({ method: 'POST', url: '/api/fs/pick-folder' })

    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    expect(within(confirm).getByTestId('confirm-workspace-path')).toHaveValue(ALPHA)
    expect(calls).toContainEqual({ method: 'POST', url: '/api/fs/pick-folder' })
  })

  test('canceling the native picker returns to the in-app browser, not a closed dialog', async () => {
    stubFetch(() => ({ canceled: true, error: null, path: null, probe: null, supported: true }))
    const onClose = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={onClose} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    await waitFor(() => {
      expect(screen.getByTestId('add-workspace-dialog')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('add-workspace-picking')).toBeNull()
    expect(screen.queryByTestId('confirm-workspace-dialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('canceled=true with an error keeps the flow open with paste fallback', async () => {
    stubFetch(() => ({
      canceled: true,
      error: 'Folder picker timed out.',
      path: null,
      probe: null,
      supported: true,
    }))
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const err = await screen.findByTestId('add-workspace-error')
    expect(within(err).getByText(/timed out/)).toBeInTheDocument()
  })

  test('supported=false opens ConfirmDialog with paste-path expanded by default', async () => {
    stubFetch(() => ({ canceled: false, error: null, path: null, probe: null, supported: false }))
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    expect(within(confirm).getByTestId('confirm-workspace-paste-path')).toBeInTheDocument()
  })

  test('probe.ok=false surfaces the error dialog with "Paste path instead" fallback', async () => {
    stubFetch(() => ({
      canceled: false,
      error: 'Selected path is outside the Akkoord browse sandbox or is not a directory.',
      path: '/outside',
      probe: { ...probeFor('/outside'), ok: false, is_dir: false },
      supported: true,
    }))
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const err = await screen.findByTestId('add-workspace-error')
    expect(within(err).getByText(/outside the Akkoord browse sandbox/)).toBeInTheDocument()

    fireEvent.click(within(err).getByRole('button', { name: /Paste path instead/ }))
    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    expect(within(confirm).getByTestId('confirm-workspace-paste-path')).toBeInTheDocument()
  })

  test('a successful pick opens the compact confirm dialog and creates with the chosen preset', async () => {
    stubFetch(() => ({
      canceled: false,
      error: null,
      path: ALPHA,
      probe: probeFor(ALPHA),
      supported: true,
    }))
    const onCreate = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={onCreate} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    fireEvent.click(within(confirm).getByTestId('workspace-command-preset'))
    fireEvent.click(within(confirm).getByTestId('workspace-command-preset-option-codex'))
    fireEvent.click(within(confirm).getByTestId('confirm-workspace-create'))

    expect(onCreate).toHaveBeenCalledWith({
      commandPresetId: 'codex',
      name: 'alpha',
      path: ALPHA,
    })
  })

  test('blocks an unavailable preset unless the user supplies a startup command', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      const u = new URL(url, 'http://127.0.0.1')
      const method = init?.method ?? 'GET'
      if (u.pathname === '/api/fs/pick-folder' && method === 'POST') {
        return json({
          canceled: false,
          error: null,
          path: ALPHA,
          probe: probeFor(ALPHA),
          supported: true,
        })
      }
      if (u.pathname === '/api/fs/browse') {
        return json(browseFixtures[u.searchParams.get('path') || ROOT] ?? browseFixtures[ROOT])
      }
      if (u.pathname === '/api/fs/probe') return json(probeFor(u.searchParams.get('path') ?? ''))
      if (u.pathname === '/api/settings/command-presets') {
        return json([
          {
            args: [],
            available: false,
            command: 'claude',
            display_name: 'Claude Code (CC)',
            id: 'claude',
          },
        ])
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    })
    const onCreate = vi.fn()
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={onCreate} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    expect(within(confirm).getByText(/Claude Code.*not installed/)).toBeInTheDocument()
    expect(within(confirm).getByTestId('confirm-workspace-create')).toBeDisabled()

    fireEvent.click(within(confirm).getByTestId('confirm-workspace-startup-toggle'))
    fireEvent.change(within(confirm).getByTestId('confirm-workspace-startup-command'), {
      target: { value: 'claude --resume f500de1d-df89-470f-a2ce-e385acffef19' },
    })
    fireEvent.click(within(confirm).getByTestId('confirm-workspace-create'))

    expect(onCreate).toHaveBeenCalledWith({
      commandPresetId: 'claude',
      name: 'alpha',
      path: ALPHA,
      startupCommand: 'claude --resume f500de1d-df89-470f-a2ce-e385acffef19',
    })
  })
})

describe('AddWorkspaceDialog — "Back to folder browser" from the compact confirm dialog', () => {
  test('returns to the default in-app browser', async () => {
    stubFetch(() => ({
      canceled: false,
      error: null,
      path: ALPHA,
      probe: probeFor(ALPHA),
      supported: true,
    }))
    render(<AddWorkspaceDialog trigger={1} onClose={() => {}} onCreate={() => {}} />)

    await screen.findByTestId('add-workspace-dialog')
    fireEvent.click(screen.getByTestId('add-workspace-system-picker'))

    const confirm = await screen.findByTestId('confirm-workspace-dialog')
    fireEvent.click(within(confirm).getByTestId('confirm-workspace-browse-toggle'))

    await screen.findByTestId('add-workspace-dialog')
    expect(screen.queryByTestId('confirm-workspace-dialog')).toBeNull()
    expect(screen.getByTestId('fs-breadcrumb')).toBeInTheDocument()
    expect(await screen.findByTestId('fs-entry-alpha')).toBeInTheDocument()
  })
})
