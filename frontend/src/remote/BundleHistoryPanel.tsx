import { useEffect, useMemo, useState } from 'react'
import { Dropdown } from '@ynput/ayon-react-components'
import {
  BUNDLE_SENTINEL,
  BundleHistoryEntry,
  getBundleDefinitionYaml,
  getBundleHistory,
  getRevisionYaml,
} from '../api'
import {
  DiffSection,
  ErrorBox,
  HistorySkeleton,
  Message,
  RevisionHeader,
  RevisionList,
  sideTitle,
  Skeleton,
} from './common'
import '../global.css'

export interface BundleHistoryPanelProps {
  bundleName: string
  /** Omit for studio-level settings. */
  projectName?: string
}

interface DiffItem {
  label: string
  previous?: string
  oldYaml: string | null
  newYaml: string | null
}

/** For a given merged entry, find the nearest earlier entry (in the
 * newest-first list) that also changed the same addon (or the bundle's
 * own pin file, for `BUNDLE_SENTINEL`) - that's this item's actual
 * previous revision, which may not be the very next merged entry since
 * other addons can have changed in between. */
function findPreviousRevision(
  entries: BundleHistoryEntry[],
  fromIndex: number,
  addonName: string,
): string | undefined {
  for (let i = fromIndex + 1; i < entries.length; i += 1) {
    if (entries[i].changed.some((change) => change.addon_name === addonName)) {
      return entries[i].revision
    }
  }
  return undefined
}

/** Dropdown value for "no addon filter" (the Dropdown treats '' as empty). */
const ALL_CHANGES = '__all__'

function changeLabel(addonName: string): string {
  return addonName === BUNDLE_SENTINEL ? 'bundle pins' : addonName
}

export default function BundleHistoryPanel({ bundleName, projectName }: BundleHistoryPanelProps) {
  const [entries, setEntries] = useState<BundleHistoryEntry[] | null>(null)
  const [variant, setVariant] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [diffs, setDiffs] = useState<DiffItem[]>([])
  const [diffError, setDiffError] = useState<string | null>(null)
  const [loadingDiff, setLoadingDiff] = useState(false)
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const [diffAttempt, setDiffAttempt] = useState(0)
  /** Only list commits that changed this addon ('' = all). */
  const [addonFilter, setAddonFilter] = useState('')

  useEffect(() => {
    let cancelled = false
    setEntries(null)
    setSelected(null)
    setHistoryError(null)
    setAddonFilter('')
    getBundleHistory({ bundleName, projectName })
      .then((res) => {
        if (cancelled) return
        setEntries(res.entries)
        setVariant(res.variant)
        if (res.entries.length > 0) {
          setSelected(res.entries[0].revision)
        }
      })
      .catch((err) => !cancelled && setHistoryError(String(err)))
    return () => {
      cancelled = true
    }
  }, [bundleName, projectName, historyAttempt])

  useEffect(() => {
    if (!entries || !selected) return
    let cancelled = false

    const index = entries.findIndex((entry) => entry.revision === selected)
    const changed = entries[index]?.changed ?? []

    setLoadingDiff(true)
    setDiffError(null)

    Promise.all(
      changed.map((change): Promise<DiffItem> => {
        const previous = findPreviousRevision(entries, index, change.addon_name)

        if (change.addon_name === BUNDLE_SENTINEL) {
          return Promise.all([
            previous ? getBundleDefinitionYaml(bundleName, previous) : Promise.resolve(null),
            getBundleDefinitionYaml(bundleName, selected),
          ]).then(([oldYaml, newYaml]) => ({
            label: changeLabel(change.addon_name),
            previous,
            oldYaml,
            newYaml,
          }))
        }

        const query = {
          addonName: change.addon_name,
          addonVersion: change.addon_version ?? '',
          variant: variant ?? 'production',
          projectName,
        }
        return Promise.all([
          previous ? getRevisionYaml(query, previous) : Promise.resolve(null),
          getRevisionYaml(query, selected),
        ]).then(([oldYaml, newYaml]) => ({
          label: `${change.addon_name} ${change.addon_version ?? ''}`.trim(),
          previous,
          oldYaml,
          newYaml,
        }))
      }),
    )
      .then((result) => !cancelled && setDiffs(result))
      .catch((err) => !cancelled && setDiffError(String(err)))
      .finally(() => !cancelled && setLoadingDiff(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, selected, diffAttempt])

  const filterOptions = useMemo(() => {
    const names = new Set<string>()
    entries?.forEach((entry) => entry.changed.forEach((change) => names.add(change.addon_name)))
    return [
      { value: ALL_CHANGES, label: 'All changes' },
      ...Array.from(names)
        .sort((a, b) =>
          a === BUNDLE_SENTINEL ? -1 : b === BUNDLE_SENTINEL ? 1 : a.localeCompare(b),
        )
        .map((name) => ({ value: name, label: changeLabel(name) })),
    ]
  }, [entries])

  const visibleEntries = useMemo(
    () =>
      addonFilter && entries
        ? entries.filter((entry) =>
            entry.changed.some((change) => change.addon_name === addonFilter),
          )
        : (entries ?? []),
    [entries, addonFilter],
  )

  // Keep a visible commit selected when the filter hides the current one.
  useEffect(() => {
    if (visibleEntries.length > 0 && !visibleEntries.some((e) => e.revision === selected)) {
      setSelected(visibleEntries[0].revision)
    }
  }, [visibleEntries, selected])

  if (historyError) {
    return <ErrorBox message={historyError} onRetry={() => setHistoryAttempt((n) => n + 1)} />
  }

  if (!entries) {
    return <HistorySkeleton />
  }

  if (entries.length === 0) {
    return (
      <Message>
        No tracked history for bundle <b>{bundleName}</b>.
      </Message>
    )
  }

  const selectedEntry = entries.find((entry) => entry.revision === selected)

  return (
    <div className="settings-git-panel-stack">
      {variant === null && (
        <div className="settings-git-notice">
          Bundle <b>{bundleName}</b> is not the production, staging or a dev bundle, so no
          per-addon settings are tracked for it — only its own pin file.
        </div>
      )}
      <div className="settings-git-panel">
        <RevisionList
          entries={visibleEntries}
          header={
            <div className="history-list-filter">
              <Dropdown
                value={[addonFilter || ALL_CHANGES]}
                options={filterOptions}
                onChange={(added) => {
                  const value = added[0] ?? ALL_CHANGES
                  setAddonFilter(value === ALL_CHANGES ? '' : value)
                }}
              />
            </div>
          }
          selected={selected}
          onSelect={setSelected}
          renderTags={(entry) =>
            entry.changed.map((change) => (
              <span
                key={change.addon_name}
                className={
                  change.addon_name === BUNDLE_SENTINEL
                    ? 'revision-chip revision-chip-bundle'
                    : change.addon_name === addonFilter
                      ? 'revision-chip revision-chip-active'
                      : 'revision-chip'
                }
              >
                {changeLabel(change.addon_name)}
              </span>
            ))
          }
        />

        <div className="settings-git-diff">
          {selectedEntry && <RevisionHeader entry={selectedEntry} />}
          {diffError ? (
            <ErrorBox message={diffError} onRetry={() => setDiffAttempt((n) => n + 1)} />
          ) : loadingDiff ? (
            <Skeleton rows={12} />
          ) : (
            diffs.map((diff) => (
              <DiffSection
                key={diff.label}
                label={diff.label}
                left={{
                  yaml: diff.oldYaml ?? '',
                  title: sideTitle(diff.previous, diff.oldYaml, 'none — first revision'),
                }}
                right={{
                  yaml: diff.newYaml ?? '',
                  title: sideTitle(selected ?? undefined, diff.newYaml, ''),
                }}
              />
            ))
          )}
        </div>
      </div>
    </div>
  )
}
