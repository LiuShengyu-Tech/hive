import * as Dialog from '@radix-ui/react-dialog'
import { AlertTriangle, FolderSearch } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { type CommandPreset, type FsProbeResponse, listCommandPresets, pickFolder } from '../api.js'
import { useI18n } from '../i18n.js'
import { ConfirmWorkspaceDialog } from './ConfirmWorkspaceDialog.js'
import { ServerBrowseDialog } from './ServerBrowseDialog.js'
import type { WorkspaceCreateInput } from './workspace-create-input.js'

type AddWorkspaceDialogProps = {
  /**
   * Discriminator: `idle` = dialog closed; any change to a non-zero value =
   * parent asked us to open a new flow. We open directly into the in-app
   * 3-pane browser (`browse`) — the native OS picker is only ever reached
   * via the explicit "Use system folder picker" button.
   */
  trigger: number
  onClose: () => void
  onCreate: (input: WorkspaceCreateInput) => Promise<unknown> | undefined
}

type Stage =
  | { kind: 'idle' }
  | { kind: 'picking' }
  | { kind: 'confirm'; probe: FsProbeResponse | null; pasteDefault: boolean }
  | { kind: 'browse' }
  | { kind: 'error'; message: string; title?: string }

const DEFAULT_COMMAND_PRESET_ID = 'claude'

const chooseDefaultCommandPresetId = (presets: CommandPreset[]) =>
  presets.some((preset) => preset.id === DEFAULT_COMMAND_PRESET_ID && preset.available)
    ? DEFAULT_COMMAND_PRESET_ID
    : (presets.find((preset) => preset.available)?.id ??
      presets[0]?.id ??
      DEFAULT_COMMAND_PRESET_ID)

export const AddWorkspaceDialog = ({ trigger, onClose, onCreate }: AddWorkspaceDialogProps) => {
  const { t } = useI18n()
  // Effect-stable view of `t`: writing to a ref lets the trigger-driven
  // useEffect read the current translator without re-running each render
  // (which would reset the flow back to `browse` every time language changes).
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  }, [t])
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [commandPresets, setCommandPresets] = useState<CommandPreset[]>([])
  const [commandPresetId, setCommandPresetId] = useState(DEFAULT_COMMAND_PRESET_ID)
  const [commandPresetError, setCommandPresetError] = useState<string | null>(null)
  const commandPresetSnapshotRef = useRef<{
    error: string | null
    id: string
    presets: CommandPreset[]
  }>({ error: null, id: DEFAULT_COMMAND_PRESET_ID, presets: [] })
  // Guards the in-flight native-picker fetch below against a dialog close
  // (or a second picker click) racing its resolution.
  const pickTokenRef = useRef(0)

  useEffect(() => {
    if (trigger === 0) return
    let cancelled = false
    setCommandPresetError(null)
    listCommandPresets()
      .then((presets) => {
        if (cancelled) return
        const nextId = presets.some(
          (preset) => preset.id === commandPresetSnapshotRef.current.id && preset.available
        )
          ? commandPresetSnapshotRef.current.id
          : chooseDefaultCommandPresetId(presets)
        commandPresetSnapshotRef.current = { error: null, id: nextId, presets }
        setCommandPresets(presets)
        setCommandPresetId(nextId)
      })
      .catch(() => {
        if (cancelled) return
        const errorMessage = tRef.current('workspace.preset.loadFailed')
        commandPresetSnapshotRef.current = {
          error: errorMessage,
          id: DEFAULT_COMMAND_PRESET_ID,
          presets: [],
        }
        setCommandPresets([])
        setCommandPresetId(DEFAULT_COMMAND_PRESET_ID)
        setCommandPresetError(errorMessage)
      })
    // Default entry point is the in-app 3-pane browser. The native OS picker
    // is opt-in only (see `handleUseSystemPicker`), never fired on open.
    setStage({ kind: 'browse' })
    return () => {
      cancelled = true
    }
  }, [trigger])

  const handleUseSystemPicker = () => {
    const token = ++pickTokenRef.current
    setStage({ kind: 'picking' })
    pickFolder()
      .then((result) => {
        if (pickTokenRef.current !== token) return
        // User canceled the native dialog — return to the in-app browser
        // rather than closing the whole Add Workspace flow, since the
        // browser (not the native picker) is the default surface now.
        if (result.canceled) {
          if (result.error) {
            setStage({ kind: 'error', message: result.error })
            return
          }
          setStage({ kind: 'browse' })
          return
        }
        if (!result.supported) {
          // Platform has no native picker wired. Pop the compact confirm with
          // the paste-path fallback expanded by default.
          setStage({ kind: 'confirm', probe: null, pasteDefault: true })
          return
        }
        if (!result.probe?.ok || !result.probe.is_dir) {
          setStage({
            kind: 'error',
            message: result.error ?? tRef.current('workspace.error.outsideSandbox'),
          })
          return
        }
        setStage({ kind: 'confirm', probe: result.probe, pasteDefault: false })
      })
      .catch((error: unknown) => {
        if (pickTokenRef.current !== token) return
        const message =
          error instanceof Error ? error.message : tRef.current('workspace.error.pickerFailed')
        setStage({ kind: 'error', message })
      })
  }

  const handleCancel = () => {
    pickTokenRef.current += 1
    setStage({ kind: 'idle' })
    onClose()
  }

  const handleCreate = (input: WorkspaceCreateInput) => {
    void Promise.resolve(onCreate(input))
      .then(() => setStage({ kind: 'idle' }))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : t('workspace.error.createFailed')
        setStage({ kind: 'error', title: t('workspace.error.createTitle'), message })
      })
  }

  const handleCommandPresetChange = (value: string) => {
    commandPresetSnapshotRef.current = { ...commandPresetSnapshotRef.current, id: value }
    setCommandPresetId(value)
  }

  const renderedCommandPresets =
    commandPresets.length > 0 || commandPresetError
      ? commandPresets
      : commandPresetSnapshotRef.current.presets
  const renderedCommandPresetId =
    commandPresetId === ''
      ? ''
      : renderedCommandPresets.length > 0 &&
          !renderedCommandPresets.some(
            (preset) => preset.id === commandPresetId && preset.available
          )
        ? commandPresetSnapshotRef.current.id
        : commandPresetId
  const renderedCommandPresetError = commandPresetError ?? commandPresetSnapshotRef.current.error

  if (stage.kind === 'idle') return null
  if (stage.kind === 'picking') {
    // Esc / click-outside cancels the in-flight picker; without onOpenChange
    // the dialog was unkillable until the native picker resolved. Return to
    // the in-app browser (the default surface) rather than closing outright.
    const cancelPicking = () => {
      pickTokenRef.current += 1
      setStage({ kind: 'browse' })
    }
    return (
      <Dialog.Root open onOpenChange={(next) => !next && cancelPicking()}>
        <Dialog.Portal>
          <Dialog.Overlay className="app-overlay fixed inset-0 z-40" />
          <Dialog.Content
            data-testid="add-workspace-picking"
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <Dialog.Title className="sr-only">{t('workspace.picking.title')}</Dialog.Title>
            <div
              data-testid="add-workspace-picking-panel"
              className="dialog-scale-pop elev-2 flex items-center gap-3 rounded-lg border px-5 py-4"
              style={{
                background: 'var(--bg-elevated)',
                borderColor: 'var(--border-bright)',
              }}
            >
              <FolderSearch
                size={18}
                aria-hidden
                className="animate-pulse"
                style={{ color: 'var(--accent)' }}
              />
              <span className="text-sm text-pri">{t('workspace.picking.message')}</span>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }
  if (stage.kind === 'error') {
    return (
      <Dialog.Root open onOpenChange={(open) => !open && handleCancel()}>
        <Dialog.Portal>
          <Dialog.Overlay className="app-overlay fixed inset-0 z-40" />
          <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
            <Dialog.Content
              data-testid="add-workspace-error"
              className="dialog-scale-pop elev-2 pointer-events-auto w-[440px] max-w-[calc(100vw-32px)] rounded-lg border p-5"
              style={{
                background: 'var(--bg-elevated)',
                borderColor: 'var(--border-bright)',
              }}
            >
              <div className="flex items-start gap-3">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded"
                  style={{
                    background: 'color-mix(in oklab, var(--status-red) 14%, transparent)',
                    color: 'var(--status-red)',
                  }}
                >
                  <AlertTriangle size={18} aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <Dialog.Title className="text-lg font-semibold text-pri">
                    {stage.title ?? t('workspace.error.pickerFailed')}
                  </Dialog.Title>
                  <Dialog.Description className="mt-1.5 break-words text-sm text-ter">
                    {stage.message}
                  </Dialog.Description>
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={handleCancel} className="icon-btn">
                  {t('common.close')}
                </button>
                <button
                  type="button"
                  onClick={() => setStage({ kind: 'confirm', probe: null, pasteDefault: true })}
                  className="icon-btn icon-btn--primary"
                >
                  {t('workspace.error.pastePathInstead')}
                </button>
              </div>
            </Dialog.Content>
          </div>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }
  if (stage.kind === 'browse') {
    return (
      <ServerBrowseDialog
        commandPresetError={renderedCommandPresetError}
        commandPresetId={renderedCommandPresetId}
        commandPresets={renderedCommandPresets}
        onClose={handleCancel}
        onCommandPresetChange={handleCommandPresetChange}
        onCreate={handleCreate}
        onUseSystemPicker={handleUseSystemPicker}
        open
      />
    )
  }
  return (
    <ConfirmWorkspaceDialog
      commandPresetError={renderedCommandPresetError}
      commandPresetId={renderedCommandPresetId}
      commandPresets={renderedCommandPresets}
      pasteFallbackDefault={stage.pasteDefault}
      probe={stage.probe}
      onCancel={handleCancel}
      onCommandPresetChange={handleCommandPresetChange}
      onCreate={handleCreate}
      onOpenServerBrowse={() => setStage({ kind: 'browse' })}
    />
  )
}
