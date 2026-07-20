import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

import type { TranslationKey } from '../i18n.js'
import { useI18n } from '../i18n.js'
import { Tooltip } from '../ui/Tooltip.js'
import {
  FailedBody,
  type OrchestratorPaneState,
  StartingBody,
  StoppedBody,
} from './OrchestratorPane.js'
import { useWorkerModalResize, WORKER_MODAL_MIN } from './useWorkerModalResize.js'

const ORCHESTRATOR_MODAL_STORAGE_KEY = 'akkoord.orchestrator-modal.width'

const stateDescriptionKey: Record<OrchestratorPaneState['kind'], TranslationKey> = {
  failed: 'orchestrator.failed',
  running: 'common.running',
  starting: 'orchestrator.startingTitle',
  stopped: 'orchestrator.stoppedTitle',
}

type OrchestratorTerminalModalProps = {
  onClose: () => void
  onRemoveWorkspace: () => void
  onRestart: () => void
  onStart: () => void
  state: OrchestratorPaneState
}

/**
 * CMD popup for the Orchestrator PTY — same overlay/fade/resizable-width
 * mechanics as WorkerModal, opened from the Console header instead of a
 * worker card. Renders the single `orch-pty-${runId}` portal target when
 * running; the always-mounted ConsolePane never renders that id, so there is
 * never more than one live target for a given run and the existing
 * TerminalView instance simply migrates in without reconnecting or losing
 * scrollback.
 */
export const OrchestratorTerminalModal = ({
  onClose,
  onRemoveWorkspace,
  onRestart,
  onStart,
  state,
}: OrchestratorTerminalModalProps) => {
  const { t } = useI18n()
  const resize = useWorkerModalResize(ORCHESTRATOR_MODAL_STORAGE_KEY)

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose()
  }

  return (
    <Dialog.Root open onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          data-testid="orchestrator-modal-overlay"
          className="app-overlay fixed inset-0 z-40"
        />
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center">
          <Dialog.Content
            data-testid="orchestrator-modal"
            aria-label={t('orchestrator.modalTitle')}
            className="dialog-scale-pop pointer-events-auto relative flex h-screen max-h-screen max-w-full flex-col overflow-hidden"
            onEscapeKeyDown={(event) => event.preventDefault()}
            style={{
              background: 'var(--bg-1)',
              width: `${resize.width}px`,
            }}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: aria role="separator" is the canonical resize-handle role */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t('orchestrator.widthResize')}
              aria-valuemin={WORKER_MODAL_MIN}
              aria-valuenow={Math.round(resize.width)}
              className="modal-resize-handle modal-resize-handle--left"
              tabIndex={-1}
              data-resizing={resize.resizing || undefined}
              onPointerDown={resize.beginResize('left')}
            />
            {/* biome-ignore lint/a11y/useSemanticElements: aria role="separator" is the canonical resize-handle role */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t('orchestrator.widthResize')}
              aria-valuemin={WORKER_MODAL_MIN}
              aria-valuenow={Math.round(resize.width)}
              className="modal-resize-handle modal-resize-handle--right"
              tabIndex={-1}
              data-resizing={resize.resizing || undefined}
              onPointerDown={resize.beginResize('right')}
            />
            <Dialog.Title className="sr-only">{t('orchestrator.modalTitle')}</Dialog.Title>
            <Dialog.Description className="sr-only">
              {t(stateDescriptionKey[state.kind])}
            </Dialog.Description>

            <div
              className="relative flex min-h-0 flex-1 flex-col p-3"
              data-testid="orchestrator-modal-terminal-slot"
            >
              <Tooltip label={t('common.close')}>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label={t('common.close')}
                    className="float-action absolute top-4 right-4 z-10"
                    data-testid="orchestrator-modal-close"
                  >
                    <X size={14} aria-hidden />
                  </button>
                </Dialog.Close>
              </Tooltip>

              <div
                className="flex min-h-0 flex-1 rounded-lg border"
                style={{ background: 'var(--bg-crust)', borderColor: 'var(--border)' }}
              >
                {state.kind === 'running' ? (
                  <div
                    id={`orch-pty-${state.runId}`}
                    className="flex h-full w-full"
                    data-pty-slot="orchestrator"
                    data-testid="orchestrator-modal-pty"
                  />
                ) : state.kind === 'failed' ? (
                  <FailedBody
                    error={state.error}
                    onRemoveWorkspace={onRemoveWorkspace}
                    onRestart={onRestart}
                  />
                ) : state.kind === 'stopped' ? (
                  <StoppedBody onStart={onStart} />
                ) : (
                  <StartingBody />
                )}
              </div>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
