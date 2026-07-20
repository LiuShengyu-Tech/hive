import { useCallback, useEffect, useRef, useState } from 'react'

import { browseFs, type FsBrowseEntryPayload } from '../api.js'
import { buildBreadcrumbs } from './path-breadcrumbs.js'

export interface FsTreeNodeState {
  children?: FsBrowseEntryPayload[]
  error?: string
  loading: boolean
}

/**
 * Lazy directory tree for the left-column "Locations" nav. Separate cache
 * from `useFsBrowser`'s content-pane state — a tree node can be expanded
 * (and thus fetched) without changing what the middle column shows.
 */
export const useFsTree = (rootPath: string, currentPath: string, enabled: boolean) => {
  const [nodes, setNodes] = useState<Record<string, FsTreeNodeState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const loadedRef = useRef<Set<string>>(new Set())

  const loadChildren = useCallback((path: string) => {
    if (loadedRef.current.has(path)) return
    loadedRef.current.add(path)
    setNodes((prev) => ({ ...prev, [path]: { loading: true } }))
    browseFs(path)
      .then((result) => {
        setNodes((prev) => ({
          ...prev,
          [path]: result.ok
            ? { children: result.entries, loading: false }
            : { error: result.error ?? 'Failed to load directory', loading: false },
        }))
      })
      .catch(() => {
        // Allow a retry on the next expand — a transient network error while
        // the dialog is open shouldn't permanently blank this branch.
        loadedRef.current.delete(path)
        setNodes((prev) => ({
          ...prev,
          [path]: { error: 'Failed to load directory', loading: false },
        }))
      })
  }, [])

  const toggle = useCallback(
    (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(path)) {
          next.delete(path)
        } else {
          next.add(path)
          loadChildren(path)
        }
        return next
      })
    },
    [loadChildren]
  )

  useEffect(() => {
    if (enabled) return
    // Dialog closed — drop cached state so a stale tree doesn't flash before
    // the next open's root has loaded.
    setNodes({})
    setExpanded(new Set())
    loadedRef.current = new Set()
  }, [enabled])

  useEffect(() => {
    if (!enabled || !rootPath || !currentPath) return
    const ancestors = buildBreadcrumbs(currentPath, rootPath).map((segment) => segment.path)
    if (ancestors.length === 0) return
    setExpanded((prev) => {
      const next = new Set(prev)
      for (const path of ancestors) next.add(path)
      return next
    })
    for (const path of ancestors) loadChildren(path)
  }, [enabled, rootPath, currentPath, loadChildren])

  return { expanded, loadChildren, nodes, toggle }
}
