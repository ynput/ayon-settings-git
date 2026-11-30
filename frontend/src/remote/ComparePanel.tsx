import { useEffect, useMemo, useState } from 'react'
import { dump } from 'js-yaml'
import { Button, Dropdown, InputSwitch } from '@ynput/ayon-react-components'
import { AddonListItem, BundleListItem, getLiveSettings } from '../api'
import {
  DiffSection,
  Field,
  Message,
  SegmentedControl,
  Skeleton,
  usePersistentState,
} from './common'
import '../global.css'

type Kind = 'addon' | 'bundle'

interface Option {
  value: string
  label: string
}

export interface ComparePanelProps {
  addons: AddonListItem[]
  bundles: BundleListItem[]
  variantOptions: Option[]
  /** Omit for studio-level settings. */
  projectName?: string
  /** Addon to preselect (e.g. the most recently changed one). */
  defaultAddon?: string
}

interface AddonSide {
  version: string
  variant: string
}

interface BundleSide {
  bundleName: string
  variant: string
}

interface CompareItem {
  /** Stable id, also the anchor target of the summary bar's links. */
  key: string
  label: string
  /** Which side doesn't have this addon at all (bundle compare). */
  missing?: 'left' | 'right'
  oldYaml: string
  newYaml: string
  leftTitle: string
  rightTitle: string
}

function toYaml(data: unknown): string {
  return dump(data, { sortKeys: true, noRefs: true })
}

/** The variant a bundle's settings live under: its production/staging
 * role, or its own name for a dev bundle. Bundles with no role have no
 * variant of their own, so they fall back to production. */
function bundleVariant(bundle: BundleListItem | undefined): string {
  if (!bundle) return 'production'
  if (bundle.isProduction) return 'production'
  if (bundle.isStaging) return 'staging'
  if (bundle.isDev) return bundle.name
  return 'production'
}

async function loadSettingsYaml(
  addonName: string,
  addonVersion: string,
  variant: string,
  projectName: string | undefined,
): Promise<string> {
  try {
    const settings = await getLiveSettings({ addonName, addonVersion, variant, projectName })
    return toYaml(settings)
  } catch (err) {
    // Shown inside the diff rather than failing the whole comparison, so
    // one addon without a readable settings model doesn't hide the rest.
    return `# ${String(err)}\n`
  }
}

async function compareAddonSides(
  addonName: string,
  left: AddonSide,
  right: AddonSide,
  projectName: string | undefined,
): Promise<CompareItem[]> {
  const [oldYaml, newYaml] = await Promise.all([
    loadSettingsYaml(addonName, left.version, left.variant, projectName),
    loadSettingsYaml(addonName, right.version, right.variant, projectName),
  ])
  return [
    {
      key: addonName,
      label: addonName,
      oldYaml,
      newYaml,
      leftTitle: `${left.version} (${left.variant})`,
      rightTitle: `${right.version} (${right.variant})`,
    },
  ]
}

async function compareBundleSides(
  leftBundle: BundleListItem,
  leftVariant: string,
  rightBundle: BundleListItem,
  rightVariant: string,
  projectName: string | undefined,
  addonTitle: (addonName: string) => string,
  onProgress: (done: number, total: number) => void,
): Promise<CompareItem[]> {
  const pins: CompareItem = {
    key: '__bundle__',
    label: 'Bundle pins',
    oldYaml: toYaml(leftBundle.addons),
    newYaml: toYaml(rightBundle.addons),
    leftTitle: leftBundle.name,
    rightTitle: rightBundle.name,
  }

  const addonNames = Array.from(
    new Set([...Object.keys(leftBundle.addons), ...Object.keys(rightBundle.addons)]),
  ).sort()

  let done = 0
  onProgress(0, addonNames.length)
  const addonItems = await Promise.all(
    addonNames.map(async (addonName): Promise<CompareItem> => {
      const leftVersion = leftBundle.addons[addonName] ?? null
      const rightVersion = rightBundle.addons[addonName] ?? null

      const sameSource = leftVersion === rightVersion && leftVariant === rightVariant
      const [oldYaml, newYaml] = await Promise.all([
        leftVersion ? loadSettingsYaml(addonName, leftVersion, leftVariant, projectName) : '',
        // Identical version + variant means identical settings - skip the
        // second request and reuse the left side.
        rightVersion && !sameSource
          ? loadSettingsYaml(addonName, rightVersion, rightVariant, projectName)
          : null,
      ])

      done += 1
      onProgress(done, addonNames.length)
      return {
        key: addonName,
        label: addonTitle(addonName),
        missing: !leftVersion ? 'left' : !rightVersion ? 'right' : undefined,
        oldYaml,
        newYaml: newYaml ?? (rightVersion ? oldYaml : ''),
        leftTitle: leftVersion
          ? `${leftBundle.name}: ${leftVersion} (${leftVariant})`
          : `${leftBundle.name}: (not in bundle)`,
        rightTitle: rightVersion
          ? `${rightBundle.name}: ${rightVersion} (${rightVariant})`
          : `${rightBundle.name}: (not in bundle)`,
      }
    }),
  )

  return [pins, ...addonItems]
}

export default function ComparePanel({
  addons,
  bundles,
  variantOptions,
  projectName,
  defaultAddon,
}: ComparePanelProps) {
  const [kind, setKind] = usePersistentState<Kind>('compareKind', 'addon')
  const [hideUnchanged, setHideUnchanged] = usePersistentState('hideUnchanged', true)

  const [addonName, setAddonName] = useState(
    defaultAddon && addons.some((addon) => addon.name === defaultAddon)
      ? defaultAddon
      : (addons[0]?.name ?? ''),
  )
  const versions = useMemo(
    () => addons.find((addon) => addon.name === addonName)?.versions ?? [],
    [addons, addonName],
  )
  const [leftAddon, setLeftAddon] = useState<AddonSide>({ version: '', variant: 'production' })
  const [rightAddon, setRightAddon] = useState<AddonSide>({ version: '', variant: 'production' })

  // Default to "previous version vs latest version" whenever the addon
  // changes or a picked version no longer exists for it.
  useEffect(() => {
    if (versions.length === 0) return
    const latest = versions[versions.length - 1]
    const previous = versions[versions.length - 2]
    // With a single version, comparing it to itself is pointless -
    // compare its production and staging settings instead.
    setLeftAddon((side) =>
      versions.includes(side.version)
        ? side
        : { version: previous ?? latest, variant: 'production' },
    )
    setRightAddon((side) =>
      versions.includes(side.version)
        ? side
        : { version: latest, variant: previous ? 'production' : 'staging' },
    )
  }, [versions])

  const [leftBundle, setLeftBundle] = useState<BundleSide>(() => {
    const bundle = bundles.find((b) => b.isProduction) ?? bundles[0]
    return { bundleName: bundle?.name ?? '', variant: bundleVariant(bundle) }
  })
  const [rightBundle, setRightBundle] = useState<BundleSide>(() => {
    // Prefer a staging bundle that differs from production; otherwise the
    // newest other non-dev bundle (the API lists newest first), so the
    // default comparison isn't a bundle against itself.
    const production = bundles.find((b) => b.isProduction)
    const others = bundles.filter((b) => b !== production)
    const bundle =
      others.find((b) => b.isStaging) ??
      others.find((b) => !b.isDev) ??
      others[0] ??
      bundles[0]
    return { bundleName: bundle?.name ?? '', variant: bundleVariant(bundle) }
  })

  const [items, setItems] = useState<CompareItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    let cancelled = false
    let request: Promise<CompareItem[]> | null = null

    if (kind === 'addon') {
      if (addonName && leftAddon.version && rightAddon.version) {
        request = compareAddonSides(addonName, leftAddon, rightAddon, projectName)
      }
    } else {
      const left = bundles.find((b) => b.name === leftBundle.bundleName)
      const right = bundles.find((b) => b.name === rightBundle.bundleName)
      if (left && right) {
        request = compareBundleSides(
          left,
          leftBundle.variant,
          right,
          rightBundle.variant,
          projectName,
          (name) => addons.find((addon) => addon.name === name)?.title ?? name,
          (done, total) => {
            if (!cancelled) setProgress({ done, total })
          },
        )
      }
    }

    if (!request) {
      setItems(null)
      return
    }

    setLoading(true)
    setProgress(null)
    request
      .then((result) => {
        if (!cancelled) setItems(result)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [kind, addonName, leftAddon, rightAddon, leftBundle, rightBundle, bundles, addons, projectName])

  const swapSides = () => {
    if (kind === 'addon') {
      setLeftAddon(rightAddon)
      setRightAddon(leftAddon)
    } else {
      setLeftBundle(rightBundle)
      setRightBundle(leftBundle)
    }
  }

  const versionOptions = versions.map((version) => ({ value: version, label: version }))
  const bundleOptions = bundles.map((bundle) => ({
    value: bundle.name,
    label: bundle.isProduction
      ? `${bundle.name} (production)`
      : bundle.isStaging
        ? `${bundle.name} (staging)`
        : bundle.isDev
          ? `${bundle.name} (dev)`
          : bundle.name,
  }))

  const renderAddonSide = (
    title: string,
    side: AddonSide,
    setSide: (side: AddonSide) => void,
  ) => (
    <div className="settings-git-compare-side">
      <div className="settings-git-section-title">{title}</div>
      <Field label="Version">
        <Dropdown
          value={side.version ? [side.version] : []}
          options={versionOptions}
          disabled={versions.length === 0}
          onChange={(added) => setSide({ ...side, version: added[0] ?? '' })}
        />
      </Field>
      <Field label="Variant">
        <Dropdown
          value={[side.variant]}
          options={variantOptions}
          onChange={(added) => setSide({ ...side, variant: added[0] ?? 'production' })}
        />
      </Field>
    </div>
  )

  const renderBundleSide = (
    title: string,
    side: BundleSide,
    setSide: (side: BundleSide) => void,
  ) => (
    <div className="settings-git-compare-side">
      <div className="settings-git-section-title">{title}</div>
      <Field label="Bundle">
        <Dropdown
          value={side.bundleName ? [side.bundleName] : []}
          options={bundleOptions}
          disabled={bundles.length === 0}
          onChange={(added) => {
            const bundleName = added[0] ?? ''
            const bundle = bundles.find((b) => b.name === bundleName)
            setSide({ bundleName, variant: bundleVariant(bundle) })
          }}
        />
      </Field>
      <Field label="Variant">
        <Dropdown
          value={[side.variant]}
          options={variantOptions}
          onChange={(added) => setSide({ ...side, variant: added[0] ?? 'production' })}
        />
      </Field>
    </div>
  )

  const changedItems = items?.filter((item) => item.oldYaml !== item.newYaml) ?? []
  const changedCount = changedItems.length
  const unchangedCount = (items?.length ?? 0) - changedCount
  const visibleItems = hideUnchanged ? changedItems : (items ?? [])

  return (
    <div className="settings-git-compare">
      <div className="settings-git-filters">
        <SegmentedControl<Kind>
          size="small"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'addon', label: 'Addon versions' },
            { value: 'bundle', label: 'Bundles' },
          ]}
        />
        {kind === 'addon' && (
          <Field label="Addon">
            <Dropdown
              value={addonName ? [addonName] : []}
              options={addons}
              dataKey="name"
              labelKey="title"
              search
              onChange={(added) => setAddonName(added[0] ?? '')}
            />
          </Field>
        )}
        <label className="filter-field filter-switch">
          <InputSwitch
            checked={hideUnchanged}
            compact
            onChange={() => setHideUnchanged(!hideUnchanged)}
          />
          <span className="filter-label">Hide unchanged</span>
        </label>
      </div>

      <div className="settings-git-compare-sides">
        {kind === 'addon' ? (
          <>
            {renderAddonSide('Left', leftAddon, setLeftAddon)}
            <SwapButton onClick={swapSides} />
            {renderAddonSide('Right', rightAddon, setRightAddon)}
          </>
        ) : (
          <>
            {renderBundleSide('Left', leftBundle, setLeftBundle)}
            <SwapButton onClick={swapSides} />
            {renderBundleSide('Right', rightBundle, setRightBundle)}
          </>
        )}
      </div>

      <div className="settings-git-diff">
        {loading ? (
          <Skeleton
            rows={10}
            label={
              progress && progress.total > 1
                ? `Loading settings… ${progress.done} / ${progress.total} addons`
                : 'Loading settings…'
            }
          />
        ) : !items ? (
          <Message>Pick both sides to compare.</Message>
        ) : (
          <>
            {items.length > 1 && (
              <div className="compare-summary">
                <span>
                  <b>{changedCount}</b> differing · {unchangedCount} identical
                  {hideUnchanged && unchangedCount > 0 ? ' (hidden)' : ''}
                </span>
                {changedItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="revision-chip summary-link"
                    onClick={() =>
                      document
                        .getElementById(`compare-${item.key}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            {visibleItems.length === 0 ? (
              <Message>Both sides are identical.</Message>
            ) : (
              visibleItems.map((item) => (
                <DiffSection
                  key={item.key}
                  id={`compare-${item.key}`}
                  label={item.label}
                  badges={
                    item.missing && (
                      <span className="revision-chip revision-chip-reset">
                        not in {item.missing} bundle
                      </span>
                    )
                  }
                  left={{ yaml: item.oldYaml, title: item.leftTitle }}
                  right={{ yaml: item.newYaml, title: item.rightTitle }}
                />
              ))
            )}
          </>
        )}
      </div>
    </div>
  )
}

function SwapButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      className="compare-swap"
      icon="swap_horiz"
      variant="text"
      title="Swap left and right"
      onClick={onClick}
    />
  )
}
