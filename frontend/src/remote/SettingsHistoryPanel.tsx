import { useEffect, useState } from 'react'
import { getHistory, getRevisionYaml, HistoryEntry, HistoryQuery } from '../api'
import {
  DiffView,
  ErrorBox,
  HistorySkeleton,
  Message,
  RevisionHeader,
  RevisionList,
  sideTitle,
  Skeleton,
} from './common'
import '../global.css'

export interface SettingsHistoryPanelProps {
  /** Name of the addon whose settings history is being browsed
   * (NOT this addon - the one the settings belong to). */
  addonName: string
  addonVersion: string
  variant?: string
  /** Omit for studio-level settings. */
  projectName?: string
}

interface LoadedDiff {
  previous?: string
  oldYaml: string | null
  newYaml: string | null
}

export default function SettingsHistoryPanel({
  addonName,
  addonVersion,
  variant = 'production',
  projectName,
}: SettingsHistoryPanelProps) {
  const query: HistoryQuery = { addonName, addonVersion, variant, projectName }

  const [history, setHistory] = useState<HistoryEntry[] | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [diff, setDiff] = useState<LoadedDiff | null>(null)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [loadingDiff, setLoadingDiff] = useState(false)
  // Bumped by the Retry buttons to re-run the matching effect.
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const [diffAttempt, setDiffAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setHistory(null)
    setSelected(null)
    setHistoryError(null)
    getHistory(query)
      .then((entries) => {
        if (cancelled) return
        setHistory(entries)
        if (entries.length > 0) {
          setSelected(entries[0].revision)
        }
      })
      .catch((err) => !cancelled && setHistoryError(String(err)))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addonName, addonVersion, variant, projectName, historyAttempt])

  useEffect(() => {
    if (!history || !selected) return
    let cancelled = false

    const index = history.findIndex((entry) => entry.revision === selected)
    const previous = history[index + 1]?.revision

    setLoadingDiff(true)
    setDiffError(null)

    Promise.all([
      previous ? getRevisionYaml(query, previous) : Promise.resolve(null),
      getRevisionYaml(query, selected),
    ])
      .then(([oldYaml, newYaml]) => {
        if (!cancelled) setDiff({ previous, oldYaml, newYaml })
      })
      .catch((err) => !cancelled && setDiffError(String(err)))
      .finally(() => !cancelled && setLoadingDiff(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, selected, diffAttempt])

  if (historyError) {
    return <ErrorBox message={historyError} onRetry={() => setHistoryAttempt((n) => n + 1)} />
  }

  if (!history) {
    return <HistorySkeleton />
  }

  if (history.length === 0) {
    return (
      <Message>
        No tracked history for <b>{addonName} {addonVersion}</b> ({variant}
        {projectName ? `, project ${projectName}` : ', studio settings'}).
      </Message>
    )
  }

  const selectedEntry = history.find((entry) => entry.revision === selected)

  return (
    <div className="settings-git-panel">
      <RevisionList entries={history} selected={selected} onSelect={setSelected} />

      <div className="settings-git-diff">
        {selectedEntry && <RevisionHeader entry={selectedEntry} />}
        {diffError ? (
          <ErrorBox message={diffError} onRetry={() => setDiffAttempt((n) => n + 1)} />
        ) : loadingDiff || !diff ? (
          <Skeleton rows={12} />
        ) : (
          <DiffView
            left={{
              yaml: diff.oldYaml ?? '',
              title: sideTitle(diff.previous, diff.oldYaml, 'none — first revision'),
            }}
            right={{
              yaml: diff.newYaml ?? '',
              title: sideTitle(selected ?? undefined, diff.newYaml, ''),
            }}
          />
        )}
      </div>
    </div>
  )
}
