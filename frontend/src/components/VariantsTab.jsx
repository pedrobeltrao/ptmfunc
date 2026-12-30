import React, { useState, useMemo } from 'react';
import { CloudDownload } from 'lucide-react';
import { api, formatNumber } from '../api';
import SiteContextBanner from './SiteContextBanner';

function sigTagClass(sig) {
  const s = String(sig || '').toLowerCase();
  if (s.includes('pathogenic') || s === 'lp/p') return 'tag-red';
  if (s.includes('benign') || s === 'lb/b') return 'tag-teal';
  return 'tag-amber';
}

export default function VariantsTab({
  uniprot,
  geneName = '',
  sites = [],
  variants = [],
  selectedSite,
  onSelectSite,
  liveVariants: hoistedLiveVariants,
  setLiveVariants: setHoistedLiveVariants,
}) {
  const [localLiveVariants, setLocalLiveVariants] = useState(null);
  const livePayload = hoistedLiveVariants !== undefined ? hoistedLiveVariants : localLiveVariants;
  const setLivePayload = setHoistedLiveVariants || setLocalLiveVariants;

  // Support both { variants, summary, truncated } object and legacy array
  const liveVariantsList = useMemo(() => {
    if (!livePayload) return null;
    if (Array.isArray(livePayload)) return livePayload;
    if (Array.isArray(livePayload.variants)) return livePayload.variants;
    return null;
  }, [livePayload]);

  const liveSummary = useMemo(() => {
    if (!livePayload || Array.isArray(livePayload)) return null;
    return livePayload.summary || null;
  }, [livePayload]);

  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(null);
  const [filterSelectedSite, setFilterSelectedSite] = useState(false);

  // Quick filter chips for Live EBI Variation
  const [liveOnlyExact, setLiveOnlyExact] = useState(false);
  const [liveOnlyPathogenic, setLiveOnlyPathogenic] = useState(false);
  const [liveOnlySomatic, setLiveOnlySomatic] = useState(false);
  const [showAllLive, setShowAllLive] = useState(false);

  const siteById = useMemo(() => new Map((sites || []).map((s) => [s.site_id, s])), [sites]);
  const siteByPos = useMemo(
    () => new Map((sites || []).map((s) => [Number(s.position), s])),
    [sites]
  );

  const resolveNearestSite = (v) => {
    if (v.nearest_site_id && siteById.has(v.nearest_site_id)) {
      return siteById.get(v.nearest_site_id);
    }
    if (v.nearest_site_position && siteByPos.has(Number(v.nearest_site_position))) {
      return siteByPos.get(Number(v.nearest_site_position));
    }
    const vPos = Number(v.position ?? v.begin);
    if (!Number.isFinite(vPos) || !sites.length) return null;
    let best = null;
    let bestDist = Infinity;
    for (const s of sites) {
      const d = Math.abs(vPos - Number(s.position));
      if (d <= 7 && d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  };

  const handleLoadLive = async () => {
    setLiveLoading(true);
    setLiveError(null);
    setShowAllLive(false);
    try {
      const data = await api.getLiveVariants(uniprot);
      if (data?.error) {
        setLiveError(data.error);
      }
      const list = data.variants || data.features || data.data || [];
      setLivePayload({
        variants: Array.isArray(list) ? list : [],
        summary: data.summary || null,
        truncated: Boolean(data.truncated),
      });
    } catch (err) {
      setLiveError(err.message || 'Failed to fetch EBI Proteins Variation data.');
    } finally {
      setLiveLoading(false);
    }
  };

  // Count humsavar variants within ±7 aa of selectedSite
  const selectedSiteHumsavarCount = useMemo(() => {
    if (!selectedSite) return 0;
    const selPos = Number(selectedSite.position);
    return (variants || []).filter(
      (v) =>
        v.nearest_site_id === selectedSite.site_id ||
        (Number.isFinite(Number(v.position)) && Math.abs(Number(v.position) - selPos) <= 7)
    ).length;
  }, [variants, selectedSite]);

  // Quick-jump pills to sites on the protein that DO have humsavar variants
  const variantJumpSites = useMemo(() => {
    const withVars = (sites || []).filter(
      (s) =>
        (s.nearbyVariants?.length || 0) > 0 && (!selectedSite || s.site_id !== selectedSite.site_id)
    );
    withVars.sort(
      (a, b) =>
        (b.exactVariants?.length || 0) - (a.exactVariants?.length || 0) ||
        (b.pathogenicVariants?.length || 0) - (a.pathogenicVariants?.length || 0) ||
        (b.nearbyVariants?.length || 0) - (a.nearbyVariants?.length || 0)
    );
    return withVars.slice(0, 4).map((s) => ({
      site: s,
      label: `${s.residue}${s.position}`,
      detail:
        s.exactVariants?.length > 0
          ? `${s.exactVariants.length} exact`
          : `(${s.nearbyVariants.length})`,
    }));
  }, [sites, selectedSite]);

  const visibleVariants = useMemo(() => {
    if (!filterSelectedSite || !selectedSite) return variants || [];
    const selPos = Number(selectedSite.position);
    return (variants || []).filter(
      (v) =>
        v.nearest_site_id === selectedSite.site_id ||
        (Number.isFinite(Number(v.position)) && Math.abs(Number(v.position) - selPos) <= 7)
    );
  }, [variants, filterSelectedSite, selectedSite]);

  // Apply filterSelectedSite + quick filter chips to liveVariants
  const visibleLiveVariants = useMemo(() => {
    if (!Array.isArray(liveVariantsList)) return null;
    let list = liveVariantsList;

    if (filterSelectedSite && selectedSite) {
      const selPos = Number(selectedSite.position);
      list = list.filter((lv) => {
        const lvPos = Number(lv.position ?? lv.begin);
        return (
          lv.nearest_site_id === selectedSite.site_id ||
          Number(lv.nearest_site_position) === selPos ||
          (Number.isFinite(lvPos) && Math.abs(lvPos - selPos) <= 7)
        );
      });
    }

    if (liveOnlyExact) {
      list = list.filter((lv) => {
        const lvPos = Number(lv.position ?? lv.begin);
        if (filterSelectedSite && selectedSite) {
          return Number.isFinite(lvPos) && lvPos === Number(selectedSite.position);
        }
        return Number(lv.distance_to_site) === 0;
      });
    }

    if (liveOnlyPathogenic) {
      list = list.filter((lv) => {
        if (lv.is_pathogenic) return true;
        const lbl = Array.isArray(lv.clinical_significances)
          ? lv.clinical_significances.join(' ').toLowerCase()
          : String(lv.clinical_significance || '').toLowerCase();
        return lbl.includes('pathogenic') && !lbl.includes('benign');
      });
    }

    if (liveOnlySomatic) {
      list = list.filter((lv) => Boolean(lv.somatic_status));
    }

    return list;
  }, [
    liveVariantsList,
    filterSelectedSite,
    selectedSite,
    liveOnlyExact,
    liveOnlyPathogenic,
    liveOnlySomatic,
  ]);

  const displayedLiveVariants = useMemo(() => {
    if (!visibleLiveVariants) return [];
    return showAllLive ? visibleLiveVariants : visibleLiveVariants.slice(0, 80);
  }, [visibleLiveVariants, showAllLive]);

  const genePrefix = geneName ? `${geneName} ` : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {selectedSite && selectedSiteHumsavarCount === 0 && (
        <SiteContextBanner
          message={
            variants.length > 0 ? (
              <>
                No curated UniProt humsavar variants within ±7 aa of{' '}
                <strong className="mono">
                  {genePrefix}
                  {selectedSite.residue}
                  {selectedSite.position}
                </strong>{' '}
                — showing <strong>{variants.length}</strong> variant
                {variants.length === 1 ? '' : 's'} near other sites below. Click &apos;Load Live EBI
                Variation&apos; for somatic TCGA/COSMIC mutations.
              </>
            ) : (
              <>
                No curated UniProt humsavar variants within ±7 aa of{' '}
                <strong className="mono">
                  {genePrefix}
                  {selectedSite.residue}
                  {selectedSite.position}
                </strong>
                . Click &apos;Load Live EBI Variation&apos; below for somatic TCGA/COSMIC mutations.
              </>
            )
          }
          jumpSites={variantJumpSites}
          onSelectSite={onSelectSite}
        />
      )}

      {selectedSite && (
        <div className="flex-between flex-wrap" style={{ gap: 10 }}>
          <label className="filter-checkbox" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={filterSelectedSite}
              onChange={(e) => setFilterSelectedSite(e.target.checked)}
            />
            Filter both humsavar &amp; live EBI variants to selected site only (
            <span className="mono">
              {selectedSite.residue}
              {selectedSite.position}
            </span>
            , ±7 aa window)
          </label>
          <span className="text-xs text-subtle">
            Click any variant row to jump to its nearest phosphosite
          </span>
        </div>
      )}

      {/* Local UniProt humsavar Disease Variants */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              Disease Variants Near Phosphosites — UniProt humsavar ({visibleVariants.length})
            </div>
            <div className="panel-subtitle">
              Human missense variants mapped within ±7 amino acids of phosphosites (distance 0 =
              exact phosphoresidue)
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleLoadLive}
            disabled={liveLoading}
          >
            <CloudDownload size={13} />
            {liveLoading
              ? 'Loading EBI Variation…'
              : liveVariantsList
              ? `Refresh Live EBI Variation (${liveVariantsList.length})`
              : 'Load Live EBI Variation (ClinVar / TCGA / COSMIC)'}
          </button>
        </div>

        {visibleVariants.length === 0 ? (
          <div className="state-box">
            No UniProt humsavar disease variants mapped within ±7 aa of phosphosites
            {filterSelectedSite ? ' for the selected site' : ''}.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Position</th>
                  <th>Change</th>
                  <th>{filterSelectedSite && selectedSite ? 'Reference Site' : 'Nearest Site'}</th>
                  <th>Distance to Site</th>
                  <th>Significance</th>
                  <th>dbSNP</th>
                  <th>Disease Association</th>
                </tr>
              </thead>
              <tbody>
                {visibleVariants.map((v, idx) => {
                  const nearest = resolveNearestSite(v);
                  const refSite = filterSelectedSite && selectedSite ? selectedSite : nearest;
                  const isSel =
                    selectedSite &&
                    ((nearest && nearest.site_id === selectedSite.site_id) ||
                      Number(v.position) === Number(selectedSite.position));
                  const dist =
                    filterSelectedSite && selectedSite
                      ? Number(v.position) - Number(selectedSite.position)
                      : nearest
                      ? Number(v.position) - Number(nearest.position)
                      : v.distance_to_site !== null && v.distance_to_site !== undefined
                      ? Number(v.distance_to_site)
                      : null;
                  const sigCode = v.clinical_significance || 'US';
                  const sigTitle =
                    String(sigCode).toUpperCase() === 'LP/P'
                      ? 'Likely Pathogenic / Pathogenic (UniProt humsavar)'
                      : sigCode;
                  return (
                    <tr
                      key={v.id || `${v.variant_id}-${idx}`}
                      className={`${nearest ? 'row-clickable' : ''} ${isSel ? 'row-selected' : ''}`}
                      onClick={() => nearest && onSelectSite && onSelectSite(nearest)}
                    >
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {v.position}
                      </td>
                      <td className="mono">
                        {v.aa_change || `${v.ref_aa || ''}${v.position}${v.alt_aa || ''}`}
                      </td>
                      <td className="mono" style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>
                        {refSite ? `${refSite.residue}${refSite.position}` : '—'}
                      </td>
                      <td className="mono">
                        {dist === 0 ? (
                          <span className="tag tag-red">Exact site (0)</span>
                        ) : dist !== null && Number.isFinite(dist) ? (
                          <span className="tag tag-muted">
                            {dist > 0 ? `+${dist}` : dist} aa
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={`tag ${sigTagClass(sigCode)}`} title={sigTitle}>
                          {sigCode}
                        </span>
                      </td>
                      <td className="mono text-xs">{v.dbsnp || '—'}</td>
                      <td style={{ maxWidth: 340 }}>{v.disease_name || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live EBI Proteins Variation Results */}
      {(liveError || visibleLiveVariants !== null) && (
        <div className="panel">
          <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
            <div className="flex-between flex-wrap" style={{ gap: 10 }}>
              <div>
                <div className="panel-title">
                  Live EBI Proteins Variation — ClinVar, TCGA, COSMIC &amp; gnomAD (
                  {visibleLiveVariants ? visibleLiveVariants.length : 0}
                  {liveVariantsList &&
                  visibleLiveVariants &&
                  visibleLiveVariants.length !== liveVariantsList.length
                    ? ` of ${liveVariantsList.length}`
                    : ''}
                  )
                </div>
                <div className="panel-subtitle">
                  Filtered to clinical/somatic missense variants within ±7 aa of phosphosites on{' '}
                  {uniprot}
                  {filterSelectedSite && selectedSite
                    ? ` (restricted to ${selectedSite.residue}${selectedSite.position} ±7 aa)`
                    : ''}
                </div>
              </div>

              {/* Quick Filter Chips */}
              <div className="preset-bar" role="group" aria-label="Filter live EBI variants">
                <button
                  type="button"
                  className={`preset-chip ${liveOnlyExact ? 'active' : ''}`}
                  onClick={() => {
                    setLiveOnlyExact((v) => !v);
                    setShowAllLive(false);
                  }}
                >
                  Exact site (0)
                </button>
                <button
                  type="button"
                  className={`preset-chip ${liveOnlyPathogenic ? 'active' : ''}`}
                  onClick={() => {
                    setLiveOnlyPathogenic((v) => !v);
                    setShowAllLive(false);
                  }}
                >
                  Pathogenic
                </button>
                <button
                  type="button"
                  className={`preset-chip ${liveOnlySomatic ? 'active' : ''}`}
                  onClick={() => {
                    setLiveOnlySomatic((v) => !v);
                    setShowAllLive(false);
                  }}
                >
                  Somatic
                </button>
                {(liveOnlyExact || liveOnlyPathogenic || liveOnlySomatic) && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setLiveOnlyExact(false);
                      setLiveOnlyPathogenic(false);
                      setLiveOnlySomatic(false);
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Live EBI Variation Summary Counts */}
            {liveSummary && (
              <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                <span className="tag tag-red">
                  Pathogenic:{' '}
                  <strong className="mono">{formatNumber(liveSummary.pathogenic_count ?? 0)}</strong>
                </span>
                <span className="tag">
                  ClinVar Pathogenic:{' '}
                  <strong className="mono">
                    {formatNumber(liveSummary.clinvar_pathogenic_count ?? 0)}
                  </strong>
                </span>
                <span className="tag tag-amber">
                  COSMIC:{' '}
                  <strong className="mono">{formatNumber(liveSummary.cosmic_count ?? 0)}</strong>
                </span>
                <span className="tag tag-amber">
                  TCGA: <strong className="mono">{formatNumber(liveSummary.tcga_count ?? 0)}</strong>
                </span>
                <span className="tag tag-blue">
                  Somatic:{' '}
                  <strong className="mono">{formatNumber(liveSummary.somatic_count ?? 0)}</strong>
                </span>
                {liveSummary.exact_site_variant_count > 0 && (
                  <span className="tag tag-red">
                    Exact Site (0):{' '}
                    <strong className="mono">
                      {formatNumber(liveSummary.exact_site_variant_count)}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {liveError && (
            <div className="panel-body">
              <div className="error-banner">{liveError}</div>
            </div>
          )}

          {!liveError && visibleLiveVariants && visibleLiveVariants.length === 0 && (
            <div className="state-box">
              No clinical missense variants within ±7 aa match the active filters
              {filterSelectedSite && selectedSite
                ? ` for ${selectedSite.residue}${selectedSite.position}`
                : ''}
              .
            </div>
          )}

          {!liveError && visibleLiveVariants && visibleLiveVariants.length > 0 && (
            <>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th>Variant</th>
                      <th>
                        {filterSelectedSite && selectedSite ? 'Reference Site' : 'Nearest Site'}
                      </th>
                      <th>Distance</th>
                      <th>Clinical Significance</th>
                      <th>Source</th>
                      <th>Disease / Phenotype</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedLiveVariants.map((lv, idx) => {
                      const nearest = resolveNearestSite(lv);
                      const lvPos = Number(lv.position ?? lv.begin);
                      const isSel =
                        selectedSite &&
                        ((nearest && nearest.site_id === selectedSite.site_id) ||
                          lvPos === Number(selectedSite.position));
                      const clinLabels = Array.isArray(lv.clinical_significances)
                        ? lv.clinical_significances.join(', ')
                        : lv.clinical_significance || lv.clinicalSignificances || 'Reported';
                      const srcLabels = Array.isArray(lv.sources)
                        ? lv.sources.join(', ')
                        : lv.source || lv.sourceType || 'EBI';
                      const diseaseLabels = Array.isArray(lv.diseases)
                        ? lv.diseases.join('; ')
                        : lv.disease || lv.diseases || '—';
                      const dist =
                        filterSelectedSite && selectedSite && Number.isFinite(lvPos)
                          ? lvPos - Number(selectedSite.position)
                          : lv.distance_to_site !== null && lv.distance_to_site !== undefined
                          ? Number(lv.distance_to_site)
                          : nearest && Number.isFinite(lvPos)
                          ? lvPos - Number(nearest.position)
                          : null;
                      const siteLbl =
                        filterSelectedSite && selectedSite
                          ? `${selectedSite.residue}${selectedSite.position}`
                          : lv.nearest_site_residue && lv.nearest_site_position
                          ? `${lv.nearest_site_residue}${lv.nearest_site_position}`
                          : nearest
                          ? `${nearest.residue}${nearest.position}`
                          : lv.nearest_site_key || lv.nearest_site_id || '—';
                      return (
                        <tr
                          key={idx}
                          className={`${nearest ? 'row-clickable' : ''} ${
                            isSel ? 'row-selected' : ''
                          }`}
                          onClick={() => nearest && onSelectSite && onSelectSite(nearest)}
                        >
                          <td className="mono" style={{ fontWeight: 600 }}>
                            {lv.position || lv.begin}
                          </td>
                          <td className="mono">
                            {lv.aa_change ||
                              `${lv.wild_type || lv.wildType || ''}${lv.position || lv.begin}${
                                lv.alt_aa || lv.mutatedType || ''
                              }`}
                          </td>
                          <td
                            className="mono text-xs"
                            style={{ fontWeight: 600, color: 'var(--accent-primary)' }}
                          >
                            {siteLbl}
                          </td>
                          <td className="mono">
                            {dist === 0 ? (
                              <span className="tag tag-red">Exact site (0)</span>
                            ) : dist !== null && Number.isFinite(dist) ? (
                              <span className="tag tag-muted">
                                {dist > 0 ? `+${dist}` : dist} aa
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <span
                              className={`tag ${
                                lv.is_pathogenic ? 'tag-red' : sigTagClass(clinLabels)
                              }`}
                            >
                              {clinLabels || (lv.somatic_status ? 'Somatic' : 'Reported')}
                            </span>
                          </td>
                          <td className="text-xs">{srcLabels}</td>
                          <td style={{ maxWidth: 320, fontSize: '0.78rem' }}>{diseaseLabels}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {visibleLiveVariants.length > 80 && (
                <div className="pagination-bar">
                  <span>
                    Showing {displayedLiveVariants.length} of {visibleLiveVariants.length} live EBI
                    variants
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setShowAllLive((v) => !v)}
                  >
                    {showAllLive
                      ? 'Show first 80'
                      : `Show all ${visibleLiveVariants.length} variants`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
