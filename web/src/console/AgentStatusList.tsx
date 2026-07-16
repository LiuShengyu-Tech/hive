import type { TeamListItem } from '../../../src/shared/types.js'
import { useI18n } from '../i18n.js'
import { Tooltip } from '../ui/Tooltip.js'
import { presentWorkerStatus } from '../worker/worker-status.js'
import { presentAgentActivity } from './agent-activity-presentation.js'

type AgentStatusListProps = {
  openTaskCount: number
  workers: TeamListItem[]
}

const pillToneByStatus: Record<ReturnType<typeof presentWorkerStatus>['kind'], string> = {
  working: 'pill--green',
  idle: 'pill--ghost',
  stopped: 'pill--red',
}

export const AgentStatusList = ({ openTaskCount, workers }: AgentStatusListProps) => {
  const { t } = useI18n()

  return (
    <div
      className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-d px-3 py-3"
      data-testid="console-agent-panel"
    >
      <div className="flex items-center justify-between text-xs font-medium text-sec">
        <span>{t('console.agents')}</span>
        <span className="pill pill--neutral">{workers.length}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {workers.length === 0 ? (
          <div className="text-xs text-ter">{t('console.noAgents')}</div>
        ) : (
          workers.map((worker) => {
            const status = presentWorkerStatus(worker)
            const activity = presentAgentActivity(t, worker)
            return (
              <div
                key={worker.id}
                className="card flex flex-col gap-1 px-2.5 py-1.5 text-xs"
                data-testid={`console-agent-${worker.id}`}
              >
                <div className="flex items-center justify-between">
                  <span className="truncate text-pri">{worker.name}</span>
                  <span className={`pill ${pillToneByStatus[status.kind]}`}>{status.label}</span>
                </div>
                <Tooltip label={activity.tooltip} side="bottom">
                  <span
                    className={`pill self-start ${activity.pillTone}`}
                    data-testid={`console-agent-activity-${worker.id}`}
                  >
                    {activity.label}
                  </span>
                </Tooltip>
              </div>
            )
          })
        )}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs font-medium text-sec">
        <span>{t('console.openTasks')}</span>
        <span className="pill pill--neutral" data-testid="console-open-task-count">
          {openTaskCount}
        </span>
      </div>
    </div>
  )
}
