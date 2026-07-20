import { ChevronDown, ChevronRight, Home } from 'lucide-react'

import { useI18n } from '../i18n.js'
import { rootLabel } from './path-breadcrumbs.js'
import type { FsTreeNodeState } from './useFsTree.js'
import { useFsTree } from './useFsTree.js'

type FsTreeNavProps = {
  currentPath: string
  onNavigate: (path: string) => void
  rootPath: string
}

type FsTreeItemProps = {
  currentPath: string
  depth: number
  expanded: Set<string>
  label: string
  nodes: Record<string, FsTreeNodeState>
  onNavigate: (path: string) => void
  onToggle: (path: string) => void
  path: string
}

const FsTreeItem = ({
  currentPath,
  depth,
  expanded,
  label,
  nodes,
  onNavigate,
  onToggle,
  path,
}: FsTreeItemProps) => {
  const { t } = useI18n()
  const isExpanded = expanded.has(path)
  const isCurrent = path === currentPath
  const node = nodes[path]
  const children = node?.children ?? []

  return (
    <div>
      <div className="flex items-center" style={{ paddingLeft: depth * 14 }}>
        <button
          type="button"
          data-testid={`fs-tree-toggle-${path}`}
          aria-label={t('workspace.browse.treeToggleAria', { name: label })}
          aria-expanded={isExpanded}
          onClick={() => onToggle(path)}
          className="flex h-6 w-6 shrink-0 items-center justify-center text-ter hover:text-pri"
        >
          {isExpanded ? (
            <ChevronDown size={12} aria-hidden />
          ) : (
            <ChevronRight size={12} aria-hidden />
          )}
        </button>
        <button
          type="button"
          data-testid={`fs-tree-node-${path}`}
          aria-current={isCurrent ? 'true' : undefined}
          onClick={() => onNavigate(path)}
          className="mono min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left text-xs hover:bg-3"
          style={
            isCurrent
              ? { background: 'var(--bg-3)', color: 'var(--text-primary)', fontWeight: 500 }
              : { color: 'var(--text-secondary)' }
          }
        >
          {label}
        </button>
      </div>
      {isExpanded ? (
        node?.loading ? (
          <p className="pl-8 py-1 text-xs text-ter" style={{ paddingLeft: (depth + 1) * 14 }}>
            {t('common.loading')}
          </p>
        ) : node?.error ? (
          <p
            className="py-1 text-xs"
            style={{ color: 'var(--status-red)', paddingLeft: (depth + 1) * 14 }}
          >
            {t('workspace.browse.treeError')}
          </p>
        ) : children.length === 0 ? null : (
          children.map((child) => (
            <FsTreeItem
              key={child.path}
              currentPath={currentPath}
              depth={depth + 1}
              expanded={expanded}
              label={child.name}
              nodes={nodes}
              onNavigate={onNavigate}
              onToggle={onToggle}
              path={child.path}
            />
          ))
        )
      ) : null}
    </div>
  )
}

/**
 * Left column of the Add Workspace 3-pane browser: an expandable tree
 * rooted at the sandbox root (== `$HOME` unless `HIVE_FS_BROWSE_ROOT` is
 * overridden), so "common locations" collapses to "the one root you're
 * allowed to see" plus its lazily-loaded subfolders.
 */
export const FsTreeNav = ({ currentPath, onNavigate, rootPath }: FsTreeNavProps) => {
  const { t } = useI18n()
  const { expanded, nodes, toggle } = useFsTree(rootPath, currentPath, true)

  if (!rootPath) return null

  return (
    <nav
      className="scroll-y min-h-[160px] py-2"
      aria-label={t('workspace.browse.tree')}
      data-testid="fs-tree-nav"
    >
      <div className="flex items-center gap-1.5 px-2 pb-1 text-xs uppercase tracking-wider text-ter">
        <Home size={11} aria-hidden />
        {t('workspace.browse.tree')}
      </div>
      <FsTreeItem
        currentPath={currentPath}
        depth={0}
        expanded={expanded}
        label={rootLabel(rootPath)}
        nodes={nodes}
        onNavigate={onNavigate}
        onToggle={toggle}
        path={rootPath}
      />
    </nav>
  )
}
