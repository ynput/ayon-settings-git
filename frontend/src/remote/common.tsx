import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import ReactDiffViewer, { DiffMethod } from 'react-diff-viewer-continued'
import { diffLines } from 'diff'
import { Button, Icon, Panel } from '@ynput/ayon-react-components'
import '../global.css'

/* ------------------------------------------------------------------ */
/* Per-viewer persisted UI state                                       */
/* ------------------------------------------------------------------ */

const STORAGE_PREFIX = 'settings_git.'

/** `useState` that remembers its value in localStorage, so a reload of
 * the AYON page doesn't reset the user's selection. Storage can be
 * unavailable (private mode, blocked site data) - then it is just state. */
export function usePersistentState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  const set = useCallback(
    (next: T) => {
      setValue(next)
      try {
        window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(next))
      } catch {
        // ignore - persistence is a convenience only
      }
    },
    [key],
  )
  return [value, set]
}

/* ------------------------------------------------------------------ */
/* Diff                                                                */
/* ------------------------------------------------------------------ */

export type DiffLayout = 'split' | 'unified'

export const DiffLayoutContext = createContext<DiffLayout>('split')

/** Diff colours mapped onto AYON's theme tokens. AYON is always dark, so
 * the viewer is forced into its dark variant instead of following the
 * OS `prefers-color-scheme` (which would give a light diff inside the
 * dark shell on a light-mode OS). */
const diffStyles = {
  variables: {
    dark: {
      diffViewerBackground: 'var(--md-sys-color-surface-container-low)',
      diffViewerColor: 'var(--md-sys-color-on-surface)',
      diffViewerTitleBackground: 'var(--md-sys-color-surface-container-high)',
      diffViewerTitleColor: 'var(--md-sys-color-on-surface)',
      diffViewerTitleBorderColor: 'var(--md-sys-color-outline-variant)',
      addedBackground: 'rgba(76, 175, 80, 0.14)',
      addedColor: 'var(--md-sys-color-on-surface)',
      wordAddedBackground: 'rgba(76, 175, 80, 0.38)',
      addedGutterBackground: 'rgba(76, 175, 80, 0.22)',
      addedGutterColor: 'var(--md-sys-color-on-surface)',
      removedBackground: 'rgba(244, 67, 54, 0.14)',
      removedColor: 'var(--md-sys-color-on-surface)',
      wordRemovedBackground: 'rgba(244, 67, 54, 0.38)',
      removedGutterBackground: 'rgba(244, 67, 54, 0.22)',
      removedGutterColor: 'var(--md-sys-color-on-surface)',
      gutterBackground: 'var(--md-sys-color-surface-container)',
      gutterBackgroundDark: 'var(--md-sys-color-surface-container)',
      gutterColor: 'var(--md-sys-color-outline)',
      emptyLineBackground: 'var(--md-sys-color-surface-container-lowest)',
      codeFoldBackground: 'var(--md-sys-color-surface-container)',
      codeFoldGutterBackground: 'var(--md-sys-color-surface-container)',
      codeFoldContentColor: 'var(--md-sys-color-primary)',
      highlightBackground: 'var(--md-sys-color-surface-container-high)',
      highlightGutterBackground: 'var(--md-sys-color-surface-container-highest)',
    },
  },
  diffContainer: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 12,
  },
  titleBlock: {
    padding: '6px 10px',
    fontSize: 12,
  },
  line: { lineHeight: '20px' },
  contentText: { lineHeight: '20px !important' },
}

export interface DiffSide {
  yaml: string
  /** Shown in the side's title bar. */
  title: string | ReactElement
}

export function DiffView({ left, right }: { left: DiffSide; right: DiffSide }) {
  const layout = useContext(DiffLayoutContext)
  // A one-sided diff (first revision, file removed, addon missing from a
  // bundle) is just a listing - half of a split view would be empty.
  const oneSided = !left.yaml || !right.yaml
  const split = layout === 'split' && !oneSided
  const title = split ? undefined : (
    <span className="diff-unified-title">
      {left.title}
      <Icon icon="arrow_forward" />
      {right.title}
    </span>
  )
  return (
    <div className="settings-git-diff-frame">
      <ReactDiffViewer
        oldValue={left.yaml}
        newValue={right.yaml}
        splitView={split}
        compareMethod={DiffMethod.WORDS}
        extraLinesSurroundingDiff={4}
        leftTitle={split ? left.title : title}
        rightTitle={split ? right.title : undefined}
        useDarkTheme
        styles={diffStyles}
      />
    </div>
  )
}

export function countChanges(oldYaml: string, newYaml: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const part of diffLines(oldYaml, newYaml)) {
    if (part.added) added += part.count ?? 0
    else if (part.removed) removed += part.count ?? 0
  }
  return { added, removed }
}

export function ChangeCounts({ oldYaml, newYaml }: { oldYaml: string; newYaml: string }) {
  const { added, removed } = useMemo(() => countChanges(oldYaml, newYaml), [oldYaml, newYaml])
  return (
    <span className="change-counts">
      {added > 0 && <span className="change-added">+{added}</span>}
      {removed > 0 && <span className="change-removed">−{removed}</span>}
      {added === 0 && removed === 0 && <span>no changes</span>}
    </span>
  )
}

/** A titled, collapsible diff with +N/−M line counts in the header. */
export function DiffSection({
  id,
  label,
  badges,
  left,
  right,
}: {
  id?: string
  label: ReactNode
  badges?: ReactNode
  left: DiffSide
  right: DiffSide
}) {
  const [open, setOpen] = useState(true)
  return (
    <section id={id} className="settings-git-diff-section">
      <button
        type="button"
        className="diff-section-header"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon icon={open ? 'expand_more' : 'chevron_right'} />
        <span className="diff-section-label">{label}</span>
        {badges}
        <ChangeCounts oldYaml={left.yaml} newYaml={right.yaml} />
      </button>
      {open && <DiffView left={left} right={right} />}
    </section>
  )
}

/** Label for a diff side: the short SHA, or why there's no content. */
export function sideTitle(
  revision: string | undefined,
  yaml: string | null,
  fallback: string,
): ReactElement {
  if (!revision) return <span className="diff-title-muted">{fallback}</span>
  if (yaml === null) {
    return (
      <span className="diff-title-muted">
        <code>{revision.slice(0, 8)}</code> · no file (settings at defaults)
      </span>
    )
  }
  return <code>{revision.slice(0, 8)}</code>
}

/* ------------------------------------------------------------------ */
/* Revisions                                                           */
/* ------------------------------------------------------------------ */

export function formatRelative(iso: string): string {
  const date = new Date(iso)
  const seconds = Math.round((date.getTime() - Date.now()) / 1000)
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ]
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) {
      return rtf.format(Math.round(seconds / size), unit)
    }
  }
  return rtf.format(seconds, 'second')
}

export type RevisionKind = 'reset' | 'import' | 'bundle' | 'settings'

export function revisionKind(message: string): RevisionKind {
  if (/reset to defaults/i.test(message)) return 'reset'
  if (/^initial import/i.test(message)) return 'import'
  if (/^bundle \S+ /i.test(message)) return 'bundle'
  return 'settings'
}

/** The service writes messages like "mcp 0.3.0 production settings
 * changed" and "bundle 2026-11-24-01 changed". The addon/version/variant
 * (or bundle name) is already shown by the filters and chips, so the
 * list shows only what happened. */
export function shortMessage(message: string): string {
  const settings = message.match(/^\S+ \S+ \S+ (settings .+)$/i)
  if (settings) return capitalize(settings[1])
  const bundle = message.match(/^bundle \S+ (.+)$/i)
  if (bundle) return capitalize(`pins ${bundle[1]}`)
  return message
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const KIND_CHIP: Partial<Record<RevisionKind, string>> = {
  reset: 'reset',
  import: 'import',
}

export interface RevisionListEntry {
  revision: string
  authored_at: string
  author: string
  message: string
}

export function RevisionList<T extends RevisionListEntry>({
  entries,
  selected,
  onSelect,
  renderTags,
  header,
}: {
  entries: T[]
  selected: string | null
  onSelect: (revision: string) => void
  renderTags?: (entry: T) => ReactNode
  header?: ReactNode
}) {
  return (
    <Panel className="settings-git-history-list">
      {header}
      {entries.map((entry) => {
        const kind = revisionKind(entry.message)
        return (
          <Button
            key={entry.revision}
            className="settings-git-history-entry"
            variant="text"
            selected={entry.revision === selected}
            onClick={() => onSelect(entry.revision)}
            title={`${entry.message}\n${entry.author} · ${new Date(entry.authored_at).toLocaleString()}\n${entry.revision}`}
          >
            <div className="revision-content">
              <div className="revision-message">
                {KIND_CHIP[kind] && (
                  <span className={`revision-chip revision-chip-${kind}`}>{KIND_CHIP[kind]}</span>
                )}
                {shortMessage(entry.message)}
              </div>
              <div className="revision-meta">
                <span className="revision-author">{entry.author}</span>
                <span>·</span>
                <span>{formatRelative(entry.authored_at)}</span>
                <code className="revision-sha">{entry.revision.slice(0, 8)}</code>
              </div>
              {renderTags && <div className="revision-tags">{renderTags(entry)}</div>}
            </div>
          </Button>
        )
      })}
    </Panel>
  )
}

export function RevisionHeader({ entry }: { entry: RevisionListEntry }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard
      ?.writeText(entry.revision)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => undefined)
  }
  return (
    <div className="revision-header">
      <div className="revision-header-title">{entry.message}</div>
      <div className="revision-meta">
        <span className="revision-author">{entry.author}</span>
        <span>·</span>
        <span>{new Date(entry.authored_at).toLocaleString()}</span>
        <button
          type="button"
          className="revision-sha revision-sha-copy"
          title={copied ? 'Copied' : `Copy full SHA ${entry.revision}`}
          onClick={copy}
        >
          <code>{entry.revision.slice(0, 12)}</code>
          <Icon icon={copied ? 'check' : 'content_copy'} />
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="settings-git-error">
      <Icon icon="error" />
      <span className="settings-git-error-text">{message.replace(/^Error: /, '')}</span>
      {onRetry && (
        <Button icon="refresh" variant="text" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}

export function Message({ children }: { children: ReactNode }) {
  return <div className="settings-git-message">{children}</div>
}

/** Shimmering placeholder blocks shown while something loads. */
export function Skeleton({
  rows = 6,
  height = 20,
  label,
}: {
  rows?: number
  height?: number
  label?: ReactNode
}) {
  return (
    <div className="skeleton-stack" aria-busy="true">
      {label && <div className="skeleton-label">{label}</div>}
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="skeleton"
          style={{ height, width: `${100 - ((i * 37) % 45)}%` }}
        />
      ))}
    </div>
  )
}

export function HistorySkeleton() {
  return (
    <div className="settings-git-panel">
      <div className="settings-git-history-list skeleton-list">
        <Skeleton rows={8} height={44} />
      </div>
      <div className="settings-git-diff">
        <Skeleton rows={1} height={52} />
        <Skeleton rows={12} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: string
  title?: string
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'normal',
}: {
  options: SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  size?: 'normal' | 'small'
}) {
  return (
    <div className={`segmented segmented-${size}`} role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          title={option.title}
          aria-selected={option.value === value}
          className={option.value === value ? 'segment segment-active' : 'segment'}
          onClick={() => onChange(option.value)}
        >
          {option.icon && <Icon icon={option.icon} />}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Inline label + control for filter bars (FormRow forces a fixed
 * 120px label column, which leaves large gaps in a horizontal bar). */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="filter-field">
      <span className="filter-label">{label}</span>
      {children}
    </div>
  )
}
