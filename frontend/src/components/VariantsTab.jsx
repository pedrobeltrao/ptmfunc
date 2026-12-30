import React, { useState, useMemo } from 'react';
import { CloudDownload } from 'lucide-react';
import { api } from '../api';

function sigTagClass(sig) {
  const s = String(sig || '').toLowerCase();
  if (s.includes('pathogenic') || s === 'lp/p') return 'tag-red';
  if (s.includes('benign') || s === 'lb/b') return 'tag-teal';
  return 'tag-amber';
}

export default function VariantsTab({
  uniprot,
  sites = [],
  variants = [],
  selectedSite,
  onSelectSite,
  liveVariants: hoistedLiveVariants,
  setLiveVariants: setHoistedLiveVariants,
}) {
  const [localLiveVariants, setLocalLiveVariants] = useState(null);
  const liveVariants = hoistedLiveVariants !== undefined ? hoistedLiveVariants : localLiveVariants;
  const setLiveVariants = setHoistedLiveVariants || setLocalLiveVariants;

  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(null);
  const [filterSelectedSite, setFilterSelectedSite] = useState(false);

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
    try {
      const data = await api.getLiveVariants(uniprot);
      const list = data.variants || data.features || data.data || [];
      setLiveVariants(Array.isArray(list) ? list : []);
    } catch (err) {
      setLiveError(err.message || 'Failed to fetch EBI Proteins Variation data.');
    } finally {
      setLiveLoading(false);
    }
  };

  const visibleVariants = useMemo(() => {
    if (!filterSelectedSite || !selectedSite) return variants || [];
    return (variants || []).filter(
      (v) =>
        v.nearest_site_id === selectedSite.site_id ||
        Math.abs(Number(v.position) - Number(selectedSite.position)) <= 7
    );
  }, [variants, filterSelectedSite, selectedSite]);

  // Apply filterSelectedSite to liveVariants as well!
  const visibleLiveVariants = useMemo(() => {
    if (!Array.isArray(liveVariants)) return null;
    if (!filterSelectedSite || !selectedSite) return liveVariants;
    return liveVariants.filter(
      (lv) =>
        lv.nearest_site_id === selectedSite.site_id ||
        Number(lv.nearest_site_position) === Number(selectedSite.position) ||
        Math.abs(Number(lv.position ?? lv.begin) - Number(selectedSite.position)) <= 7
    );
  }, [liveVariants, filterSelectedSite, selectedSite]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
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
              : liveVariants
              ? `Refresh Live EBI Variation (${liveVariants.length})`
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
                  <th>Nearest Site</th>
                  <th>Distance to Site</th>
                  <th>Significance</th>
                  <th>dbSNP</th>
                  <th>Disease Association</th>
                </tr>
              </thead>
              <tbody>
                {visibleVariants.map((v, idx) => {
                  const nearest = resolveNearestSite(v);
                  const isSel = selectedSite && nearest && nearest.site_id === selectedSite.site_id;
                  const dist =
                    v.distance_to_site !== null && v.distance_to_site !== undefined
                      ? Number(v.distance_to_site)
                      : nearest
                      ? Number(v.position) - Number(nearest.position)
                      : null;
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
                        {nearest ? `${nearest.residue}${nearest.position}` : '—'}
                      </td>
                      <td className="mono">
                        {dist === 0 ? (
                          <span className="tag tag-red">Exact site (0)</span>
                        ) : dist !== null ? (
                          <span className="tag tag-muted">
                            {dist > 0 ? `+${dist}` : dist} aa
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={`tag ${sigTagClass(v.clinical_significance)}`}>
                          {v.clinical_significance || 'US'}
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
          <div className="panel-header">
            <div>
              <div className="panel-title">
                Live EBI Proteins Variation — ClinVar, TCGA, COSMIC &amp; gnomAD (
                {visibleLiveVariants ? visibleLiveVariants.length : 0}
                {filterSelectedSite && liveVariants && visibleLiveVariants
                  ? ` of ${liveVariants.length}`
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
          </div>

          {liveError && (
            <div className="panel-body">
              <div className="error-banner">{liveError}</div>
            </div>
          )}

          {!liveError && visibleLiveVariants && visibleLiveVariants.length === 0 && (
            <div className="state-box">
              No clinical missense variants within ±7 aa returned by EBI Proteins API
              {filterSelectedSite ? ' for the selected site' : ''}.
            </div>
          )}

          {!liveError && visibleLiveVariants && visibleLiveVariants.length > 0 && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Variant</th>
                    <th>Nearest Site</th>
                    <th>Distance</th>
                    <th>Clinical Significance</th>
                    <th>Source</th>
                    <th>Disease / Phenotype</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLiveVariants.slice(0, 80).map((lv, idx) => {
                    const nearest = resolveNearestSite(lv);
                    const isSel =
                      selectedSite && nearest && nearest.site_id === selectedSite.site_id;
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
                      lv.distance_to_site !== null && lv.distance_to_site !== undefined
                        ? Number(lv.distance_to_site)
                        : null;
                    const siteLbl =
                      lv.nearest_site_residue && lv.nearest_site_position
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
                          ) : dist !== null ? (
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
          )}
        </div>
      )}
    </div>
  );
}
