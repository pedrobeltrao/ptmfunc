import React, { useState, useMemo } from 'react';
import { ExternalLink, CloudDownload } from 'lucide-react';
import { api } from '../api';

function sigTagClass(sig) {
  const s = String(sig || '').toLowerCase();
  if (s.includes('pathogenic') || s === 'lp/p') return 'tag-red';
  if (s.includes('benign') || s === 'lb/b') return 'tag-teal';
  return 'tag-amber';
}

export default function VariantsKinasesTab({
  uniprot,
  variants = [],
  kinases = [],
  selectedSite,
}) {
  const [liveVariants, setLiveVariants] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(null);
  const [filterSelectedSite, setFilterSelectedSite] = useState(false);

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

  const visibleKinases = useMemo(() => {
    if (!filterSelectedSite || !selectedSite) return kinases || [];
    return (kinases || []).filter((k) => k.site_id === selectedSite.site_id);
  }, [kinases, filterSelectedSite, selectedSite]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {selectedSite && (
        <div className="flex-between">
          <label className="filter-checkbox" style={{ marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={filterSelectedSite}
              onChange={(e) => setFilterSelectedSite(e.target.checked)}
            />
            Filter to selected site only (
            <span className="mono">
              {selectedSite.residue}
              {selectedSite.position}
            </span>
            )
          </label>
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
              Human missense variants mapped within ±7 amino acids of phosphosites (distance 0 = exact phosphoresidue)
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
                  <th>Distance to Site</th>
                  <th>Significance</th>
                  <th>dbSNP</th>
                  <th>Disease Association</th>
                </tr>
              </thead>
              <tbody>
                {visibleVariants.map((v, idx) => (
                  <tr key={v.id || `${v.variant_id}-${idx}`}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {v.position}
                    </td>
                    <td className="mono">
                      {v.aa_change || `${v.ref_aa || ''}${v.position}${v.alt_aa || ''}`}
                    </td>
                    <td className="mono">
                      {v.distance_to_site === 0 ? (
                        <span className="tag tag-red">Exact site (0)</span>
                      ) : v.distance_to_site !== null && v.distance_to_site !== undefined ? (
                        `${v.distance_to_site > 0 ? '+' : ''}${v.distance_to_site} aa`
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live EBI Proteins Variation Results */}
      {(liveError || liveVariants !== null) && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                Live EBI Proteins Variation — ClinVar, TCGA, COSMIC &amp; gnomAD (
                {liveVariants ? liveVariants.length : 0})
              </div>
              <div className="panel-subtitle">
                Filtered to clinical/somatic missense variants within ±7 aa of phosphosites on {uniprot}
              </div>
            </div>
          </div>

          {liveError && (
            <div className="panel-body">
              <div className="error-banner">{liveError}</div>
            </div>
          )}

          {!liveError && liveVariants && liveVariants.length === 0 && (
            <div className="state-box">
              No additional clinical missense variants within ±7 aa returned by EBI Proteins API.
            </div>
          )}

          {!liveError && liveVariants && liveVariants.length > 0 && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Variant</th>
                    <th>Nearest Site</th>
                    <th>Clinical Significance</th>
                    <th>Source</th>
                    <th>Disease / Phenotype</th>
                  </tr>
                </thead>
                <tbody>
                  {liveVariants.slice(0, 80).map((lv, idx) => {
                    const clinLabels = Array.isArray(lv.clinical_significances)
                      ? lv.clinical_significances.join(', ')
                      : lv.clinical_significance || lv.clinicalSignificances || 'Reported';
                    const srcLabels = Array.isArray(lv.sources)
                      ? lv.sources.join(', ')
                      : lv.source || lv.sourceType || 'EBI';
                    const diseaseLabels = Array.isArray(lv.diseases)
                      ? lv.diseases.join('; ')
                      : lv.disease || lv.diseases || '—';
                    const nearestLabel =
                      lv.nearest_site_residue && lv.nearest_site_position
                        ? `${lv.nearest_site_residue}${lv.nearest_site_position} (${
                            lv.distance_to_site === 0
                              ? 'exact'
                              : `${lv.distance_to_site > 0 ? '+' : ''}${lv.distance_to_site} aa`
                          })`
                        : lv.nearest_site_key || lv.nearest_site_id || '—';
                    return (
                      <tr key={idx}>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {lv.position || lv.begin}
                        </td>
                        <td className="mono">
                          {lv.aa_change ||
                            `${lv.wild_type || lv.wildType || ''}${lv.position || lv.begin}${
                              lv.alt_aa || lv.mutatedType || ''
                            }`}
                        </td>
                        <td className="mono text-xs">{nearestLabel}</td>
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

      {/* OmniPath Upstream Kinases & Phosphatases */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              Upstream Kinases &amp; Phosphatases — OmniPath ({visibleKinases.length})
            </div>
            <div className="panel-subtitle">
              Curated enzyme–substrate relationships with literature support and curation effort
            </div>
          </div>
        </div>

        {visibleKinases.length === 0 ? (
          <div className="state-box">
            No curated upstream kinases or phosphatases found in OmniPath
            {filterSelectedSite ? ' for the selected site' : ''}.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Enzyme</th>
                  <th>Modification</th>
                  <th>Curation Effort</th>
                  <th>Sources</th>
                  <th>References</th>
                </tr>
              </thead>
              <tbody>
                {visibleKinases.map((k, idx) => {
                  const pmids = (k.references_pmids || '')
                    .split(/[;,|\s]+/)
                    .filter((x) => /^\d+$/.test(x))
                    .slice(0, 3);
                  const isDephos = String(k.modification || '')
                    .toLowerCase()
                    .includes('dephos');
                  return (
                    <tr key={k.id || `${k.enzyme_gene}-${k.position}-${idx}`}>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {k.residue}
                        {k.position}
                      </td>
                      <td>
                        <strong>{k.enzyme_gene}</strong>
                        {k.enzyme_uniprot && (
                          <span className="mono text-xs text-subtle" style={{ marginLeft: 6 }}>
                            {k.enzyme_uniprot}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`tag ${isDephos ? 'tag-amber' : 'tag-teal'}`}>
                          {k.modification || 'phosphorylation'}
                        </span>
                      </td>
                      <td className="mono">{k.curation_effort ?? '—'}</td>
                      <td className="text-xs text-muted" style={{ maxWidth: 220 }}>
                        {k.sources || '—'}
                      </td>
                      <td>
                        {pmids.length > 0 ? (
                          <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                            {pmids.map((pm) => (
                              <a
                                key={pm}
                                href={`https://pubmed.ncbi.nlm.nih.gov/${pm}/`}
                                target="_blank"
                                rel="noreferrer"
                                className="mono text-xs"
                              >
                                {pm} <ExternalLink size={10} />
                              </a>
                            ))}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
