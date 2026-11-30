import { useEffect, useMemo, useState } from 'react'
import { Dropdown } from '@ynput/ayon-react-components'
import type { RemoteAddonProps } from '../remoteAddon'
import SettingsHistoryPanel from './SettingsHistoryPanel'
import BundleHistoryPanel from './BundleHistoryPanel'
import ComparePanel from './ComparePanel'
import {
  DiffLayout,
  DiffLayoutContext,
  ErrorBox,
  Field,
  HistorySkeleton,
  SegmentedControl,
  usePersistentState,
} from './common'
import {
  AddonListItem,
  BUNDLE_SENTINEL,
  BundleListItem,
  getBundleHistory,
  listAddons,
  listBundles,
  listDevBundleNames,
  listProjects,
  ProjectListItem,
} from '../api'
import '../global.css'

type Mode = 'addon' | 'bundle' | 'compare'

/** Dropdown value for "no project" - the Dropdown treats an empty string
 * as no selection and would show its placeholder instead. */
const STUDIO_SCOPE = '__studio__'

/**
 * Settings-scope page, embedded by the AYON shell as a standalone
 * iframe pointing at this addon's own built `index.html` (see
 * `server/addon.py`'s `frontend_scopes` and `frontend/src/main.tsx`),
 * not loaded via Module Federation. `props.router` is accepted (typed
 * optional) for shape-compatibility with `RemoteAddon`/`main.tsx`'s
 * standalone mount, but unused - the page has no dynamic URL segments.
 */
export default function SettingsGitPage(_props: Partial<RemoteAddonProps> = {}) {
  const [addons, setAddons] = useState<AddonListItem[] | null>(null)
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null)
  const [bundles, setBundles] = useState<BundleListItem[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Selections are remembered per viewer, so reloading the AYON page (which
  // reloads this iframe from its original URL) keeps them.
  const [mode, setMode] = usePersistentState<Mode>('mode', 'addon')
  const [addonName, setAddonName] = usePersistentState('addonName', '')
  const [addonVersion, setAddonVersion] = usePersistentState('addonVersion', '')
  const [variant, setVariant] = usePersistentState('variant', 'production')
  const [bundleName, setBundleName] = usePersistentState('bundleName', '')
  const [projectName, setProjectName] = usePersistentState('projectName', '')
  const [diffLayout, setDiffLayout] = usePersistentState<DiffLayout>('diffLayout', 'split')
  const [devBundleNames, setDevBundleNames] = useState<string[]>([])
  /** Addon name -> number of commits in the production bundle's history,
   * so addons with history can be marked and preferred. */
  const [tracked, setTracked] = useState<Map<string, number>>(new Map())

  useEffect(() => {
    Promise.all([listAddons(), listProjects(), listDevBundleNames(), listBundles()])
      .then(([addonList, projectList, devBundles, bundleList]) => {
        setAddons(addonList)
        setProjects(projectList)
        setDevBundleNames(devBundles)
        setBundles(bundleList)
        const activeBundle = bundleList.find((b) => b.isProduction) ?? bundleList[0]
        if (activeBundle && !bundleList.some((b) => b.name === bundleName)) {
          setBundleName(activeBundle.name)
        }
        if (projectName && !projectList.some((project) => project.name === projectName)) {
          setProjectName('')
        }
        const addonKnown = addonList.some((addon) => addon.name === addonName)
        if (!addonKnown && addonList.length > 0) {
          setAddonName(addonList[0].name)
        }

        // Best effort: the production bundle's history tells which addons
        // have tracked changes. Default to the most recently changed one.
        if (!activeBundle) return
        getBundleHistory({ bundleName: activeBundle.name })
          .then((history) => {
            const counts = new Map<string, number>()
            let latest: { name: string; version: string | null } | null = null
            for (const entry of history.entries) {
              for (const change of entry.changed) {
                if (change.addon_name === BUNDLE_SENTINEL) continue
                counts.set(change.addon_name, (counts.get(change.addon_name) ?? 0) + 1)
                if (!latest && entry.changed.length === 1) {
                  latest = { name: change.addon_name, version: change.addon_version }
                }
              }
            }
            setTracked(counts)
            if (!addonKnown && latest) {
              setAddonName(latest.name)
              if (latest.version) setAddonVersion(latest.version)
            }
          })
          .catch(() => undefined)
      })
      .catch((err) => setLoadError(String(err)))
    // Runs once on mount; the persisted values read here are the initial ones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const versions = useMemo(
    () => addons?.find((addon) => addon.name === addonName)?.versions ?? [],
    [addons, addonName],
  )

  useEffect(() => {
    if (versions.length > 0 && !versions.includes(addonVersion)) {
      setAddonVersion(versions[versions.length - 1])
    }
  }, [versions, addonVersion])

  // Addons with tracked history first, each labelled with its commit count.
  const addonOptions = useMemo(() => {
    const list = (addons ?? []).map((addon) => {
      const count = tracked.get(addon.name)
      return { ...addon, title: count ? `${addon.title} · ${count}` : addon.title }
    })
    return list.sort(
      (a, b) =>
        Number(tracked.has(b.name)) - Number(tracked.has(a.name)) ||
        a.title.localeCompare(b.title),
    )
  }, [addons, tracked])

  const variantOptions = useMemo(
    () => [
      { value: 'production', label: 'production' },
      { value: 'staging', label: 'staging' },
      ...devBundleNames.map((name) => ({ value: name, label: `${name} (dev)` })),
    ],
    [devBundleNames],
  )

  const projectOptions = useMemo(
    () => [
      { value: STUDIO_SCOPE, label: 'Studio settings' },
      ...(projects ?? []).map((project) => ({ value: project.name, label: project.name })),
    ],
    [projects],
  )

  const bundleOptions = useMemo(
    () =>
      (bundles ?? []).map((bundle) => ({
        value: bundle.name,
        label: bundle.isProduction
          ? `${bundle.name} (production)`
          : bundle.isStaging
            ? `${bundle.name} (staging)`
            : bundle.name,
      })),
    [bundles],
  )

  if (loadError) {
    return (
      <div className="settings-git-page">
        <ErrorBox message={loadError} onRetry={() => window.location.reload()} />
      </div>
    )
  }

  return (
    <div className="settings-git-page">
      <div className="settings-git-header">
        <SegmentedControl<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'addon', label: 'Addon history', icon: 'extension' },
            { value: 'bundle', label: 'Bundle history', icon: 'inventory_2' },
            { value: 'compare', label: 'Compare', icon: 'compare_arrows' },
          ]}
        />

        <div className="settings-git-filters">
          {mode === 'addon' ? (
            <>
              <Field label="Addon">
                <Dropdown
                  value={addonName ? [addonName] : []}
                  options={addonOptions}
                  dataKey="name"
                  labelKey="title"
                  search
                  disabled={!addons}
                  onChange={(added) => {
                    setAddonName(added[0] ?? '')
                    setAddonVersion('')
                  }}
                />
              </Field>
              <Field label="Version">
                <Dropdown
                  value={addonVersion ? [addonVersion] : []}
                  options={versions.map((version) => ({ value: version, label: version }))}
                  disabled={versions.length === 0}
                  onChange={(added) => setAddonVersion(added[0] ?? '')}
                />
              </Field>
              <Field label="Variant">
                <Dropdown
                  value={[variant]}
                  options={variantOptions}
                  onChange={(added) => setVariant(added[0] ?? 'production')}
                />
              </Field>
            </>
          ) : mode === 'bundle' ? (
            <Field label="Bundle">
              <Dropdown
                value={bundleName ? [bundleName] : []}
                options={bundleOptions}
                disabled={!bundles}
                onChange={(added) => setBundleName(added[0] ?? '')}
              />
            </Field>
          ) : null}
          <Field label="Scope">
            <Dropdown
              value={[projectName || STUDIO_SCOPE]}
              options={projectOptions}
              onChange={(added) => {
                const value = added[0] ?? STUDIO_SCOPE
                setProjectName(value === STUDIO_SCOPE ? '' : value)
              }}
            />
          </Field>
          <div className="filters-spacer" />
          <SegmentedControl<DiffLayout>
            size="small"
            value={diffLayout}
            onChange={setDiffLayout}
            options={[
              { value: 'split', label: 'Split', icon: 'vertical_split', title: 'Side-by-side diff' },
              { value: 'unified', label: 'Unified', icon: 'view_agenda', title: 'Inline diff' },
            ]}
          />
        </div>
      </div>

      <DiffLayoutContext.Provider value={diffLayout}>
        <div className="settings-git-body">
          {mode === 'addon' ? (
            addonVersion ? (
              <SettingsHistoryPanel
                addonName={addonName}
                addonVersion={addonVersion}
                variant={variant}
                projectName={projectName || undefined}
              />
            ) : (
              <HistorySkeleton />
            )
          ) : mode === 'compare' ? (
            addons && bundles ? (
              <ComparePanel
                addons={addons}
                bundles={bundles}
                variantOptions={variantOptions}
                projectName={projectName || undefined}
                defaultAddon={addonName}
              />
            ) : (
              <HistorySkeleton />
            )
          ) : bundleName ? (
            <BundleHistoryPanel bundleName={bundleName} projectName={projectName || undefined} />
          ) : (
            <HistorySkeleton />
          )}
        </div>
      </DiffLayoutContext.Provider>
    </div>
  )
}
