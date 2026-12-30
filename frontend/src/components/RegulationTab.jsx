import React, { useEffect, useState, useMemo } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api, formatSci } from '../api';

export default function RegulationTab({
  uniprot,
  sites = [],
  signatures = [],
  selectedSite,
  onSelectSite,
}) {
  const [protReg, setProtReg] = useState(null);
  const [protLoading, setProtLoading] = useState(false);
  const [protError, setProtError] = useState(null);

  const [siteReg, setSiteReg] = useState(null);
  const [siteLoading, setSiteLoading] = useState(false);
  const [siteError, setSiteError] = useState(null);

  const [condFilter, setCondFilter] = useState('');

  // Load protein-level qPTM summary on mount / uniprot change
  useEffect(() => {
    let cancelled = false;
    setProtLoading(true);
    setProtError(null);
    api
      .getProteinRegulation(uniprot)
      .then((data) => {
        if (!cancelled) setProtReg(data);
      })
      .catch((err) => {
        if (!cancelled) setProtError(err.message || 'Could not fetch qPTM protein summary.');
      })
      .finally(() => {
        if (!cancelled) setProtLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uniprot]);

  // Load site-level qPTM quantitative regulation when selectedSite changes
  useEffect(() => {
    if (!selectedSite || !selectedSite.position) {
      setSiteReg(null);
      return;
    }
    let cancelled = false;
    setSiteLoading(true);
    setSiteError(null);
    api
      .getSiteRegulation(uniprot, selectedSite.position)
      .then((data) => {
        if (!cancelled) setSiteReg(data);
      })
      .catch((err) => {
        if (!cancelled) setSiteError(err.message || 'Could not fetch qPTM site regulation.');
      })
      .finally(() => {
        if (!cancelled) setSiteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uniprot, selectedSite?.position]);

  // Normalize events array from backend response
  const rawEvents = useMemo(() => {
    if (!siteReg) return [];
    const list = siteReg.events || siteReg.regulations || siteReg.data || [];
    if (!Array.isArray(list)) return [];
    return list
      .map((e, idx) => {
        const log2 = Number(e.log2_ratio ?? e.log2Ratio ?? e.log2fc ?? e.ratio ?? 0);
        return {
          id: e.id || idx,
          log2_ratio: Number.isFinite(log2) ? log2 : 0,
          p_value: e.p_value ?? e.pvalue ?? e.fdr ?? null,
          condition: e.condition || e.detail_condition || e.treatment || 'Condition',
          detail_condition: e.detail_condition || e.condition || '',
          condition_type: e.condition_type || e.category || '',
          sample: e.sample || e.cell_line || e.tissue || '',
          pmid: e.pmid || e.pubmed_id || '',
        };
      })
      .filter((e) => e.log2_ratio !== 0 || e.condition);
  }, [siteReg]);

  const filteredEvents = useMemo(() => {
    const q = condFilter.trim().toLowerCase();
    const list = q
      ? rawEvents.filter(
          (e) =>
            e.condition.toLowerCase().includes(q) ||
            e.detail_condition.toLowerCase().includes(q) ||
            e.sample.toLowerCase().includes(q) ||
            e.condition_type.toLowerCase().includes(q)
        )
      : rawEvents;
    return [...list].sort((a, b) => b.log2_ratio - a.log2_ratio);
  }, [rawEvents, condFilter]);

  // Waterfall plot bars (top up + top down, up to 36 bars)
  const waterfallBars = useMemo(() => {
    if (filteredEvents.length <= 36) return filteredEvents;
    const up = filteredEvents.filter((e) => e.log2_ratio >= 0).slice(0, 18);
    const down = filteredEvents
      .filter((e) => e.log2_ratio < 0)
      .slice(-18);
    return [...up, ...down];
  }, [filteredEvents]);

  const siteSignatures = useMemo(() => {
    if (!selectedSite) return signatures || [];
    const matching = (signatures || []).filter((s) => s.site_id === selectedSite.site_id);
    return matching.length > 0 ? matching : signatures || [];
  }, [signatures, selectedSite]);

  const proteinRegSites = useMemo(() => {
    if (!protReg) return [];
    return protReg.phospho_sites || protReg.ptm_sites || protReg.sites || protReg.regulated_sites || [];
  }, [protReg]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Protein-level qPTM 3.0 Summary Strip */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              qPTM 3.0 Condition-Specific Regulation ({uniprot})
            </div>
            <div className="panel-subtitle">
              Live quantitative phosphoproteomics across drug perturbations, signaling stimuli, diseases, and time courses
            </div>
          </div>
          <div className="flex-row">
            <select
              className="select"
              style={{ fontSize: '0.8rem', padding: '5px 9px' }}
              value={selectedSite ? selectedSite.site_id : ''}
              onChange={(e) => {
                const hit = sites.find((s) => s.site_id === e.target.value);
                if (hit && onSelectSite) onSelectSite(hit);
              }}
              aria-label="Select phosphosite for qPTM regulation"
            >
              {sites.map((s) => (
                <option key={s.site_id} value={s.site_id}>
                  {s.residue}
                  {s.position} (score{' '}
                  {s.functional_score !== null && s.functional_score !== undefined
                    ? Number(s.functional_score).toFixed(2)
                    : '—'}
                  )
                </option>
              ))}
            </select>
            <a
              href={`https://qptm.omicsbio.info/result.php?keyword=${encodeURIComponent(uniprot)}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              qPTM 3.0 <ExternalLink size={12} />
            </a>
          </div>
        </div>

        <div className="panel-body">
          {protLoading && (
            <div className="flex-row text-sm text-muted">
              <span className="spinner" style={{ width: 16, height: 16 }} />
              Fetching protein-level condition summary from qPTM 3.0…
            </div>
          )}
          {protError && <div className="error-banner">{protError}</div>}
          {!protLoading && !protError && (
            <div className="flex-row flex-wrap" style={{ gap: 10 }}>
              <span className="tag tag-teal">
                Regulated Phosphosites:{' '}
                <strong className="mono">
                  {Array.isArray(proteinRegSites) ? proteinRegSites.length : protReg?.total_sites ?? '—'}
                </strong>
              </span>
              {protReg?.total_events !== undefined && (
                <span className="tag">
                  Quantified Events: <strong className="mono">{protReg.total_events}</strong>
                </span>
              )}
              {protReg?.total_conditions !== undefined && (
                <span className="tag">
                  Unique Conditions: <strong className="mono">{protReg.total_conditions}</strong>
                </span>
              )}
              {Array.isArray(proteinRegSites) &&
                proteinRegSites.slice(0, 12).map((rs, idx) => {
                  const pos = Number(rs.position ?? rs.pos);
                  const matchSite = sites.find((s) => Number(s.position) === pos);
                  const isSel = selectedSite && Number(selectedSite.position) === pos;
                  return (
                    <button
                      key={`${pos}-${idx}`}
                      type="button"
                      className={`btn btn-sm ${isSel ? 'btn-active' : ''}`}
                      onClick={() => matchSite && onSelectSite && onSelectSite(matchSite)}
                      disabled={!matchSite}
                    >
                      <span className="mono">
                        {rs.residue || matchSite?.residue || 'p'}
                        {pos}
                      </span>
                      {rs.event_count || rs.condition_count || rs.count ? (
                        <span className="text-subtle">
                          ({rs.event_count || rs.condition_count || rs.count})
                        </span>
                      ) : null}
                    </button>
                  );
                })}
            </div>
          )}
        </div>
      </div>

      {/* Site-level Waterfall Bar Plot + Conditions Table */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              Condition Regulation Waterfall —{' '}
              <span className="mono" style={{ color: 'var(--accent-primary)' }}>
                {selectedSite ? `${selectedSite.residue}${selectedSite.position}` : 'No site selected'}
              </span>
            </div>
            <div className="panel-subtitle">
              Quantitative <span className="mono">log2(Fold Change)</span> sorted from strongest upregulation (teal) to strongest downregulation (vermilion)
            </div>
          </div>
          <input
            type="text"
            className="input"
            style={{ width: 230, padding: '5px 10px', fontSize: '0.8rem' }}
            placeholder="Filter condition, drug, cell line..."
            value={condFilter}
            onChange={(e) => setCondFilter(e.target.value)}
          />
        </div>

        <div className="panel-body">
          {siteLoading && (
            <div className="state-box">
              <span className="spinner" />
              <div className="mt-1">Querying qPTM 3.0 for {selectedSite?.residue}{selectedSite?.position}…</div>
            </div>
          )}

          {!siteLoading && siteError && <div className="error-banner">{siteError}</div>}

          {!siteLoading && !siteError && waterfallBars.length === 0 && (
            <div className="state-box">
              <div className="state-box-title">No Quantitative qPTM Events Found</div>
              No condition-specific regulation records matched this site or filter. Try selecting another phosphosite above.
            </div>
          )}

          {!siteLoading && !siteError && waterfallBars.length > 0 && (
            <>
              <div style={{ overflowX: 'auto', marginBottom: 16 }}>
                <svg
                  viewBox="0 0 740 210"
                  style={{ width: '100%', height: 'auto', minWidth: 520, display: 'block' }}
                  role="img"
                  aria-label="Condition regulation waterfall bar plot"
                >
                  {(() => {
                    const padL = 48;
                    const padR = 18;
                    const padT = 16;
                    const padB = 26;
                    const pw = 740 - padL - padR;
                    const ph = 210 - padT - padB;
                    const maxAbs = Math.max(
                      1.5,
                      ...waterfallBars.map((b) => Math.abs(b.log2_ratio))
                    );
                    const zeroY = padT + ph / 2;
                    const barSlot = pw / waterfallBars.length;
                    const barW = Math.max(4, Math.min(18, barSlot * 0.72));

                    return (
                      <>
                        {/* Y gridlines */}
                        {[-maxAbs, -maxAbs / 2, 0, maxAbs / 2, maxAbs].map((val, i) => {
                          const y = zeroY - (val / maxAbs) * (ph / 2);
                          return (
                            <g key={i}>
                              <line
                                x1={padL}
                                x2={740 - padR}
                                y1={y}
                                y2={y}
                                stroke={val === 0 ? '#64748B' : '#EEF2F6'}
                                strokeWidth={val === 0 ? 1.2 : 1}
                              />
                              <text
                                x={padL - 7}
                                y={y + 3}
                                textAnchor="end"
                                fontSize="9.5"
                                fontFamily="var(--font-mono)"
                                fill="#64748B"
                              >
                                {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                              </text>
                            </g>
                          );
                        })}

                        <text
                          x={14}
                          y={zeroY}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#475569"
                          transform={`rotate(-90 14 ${zeroY})`}
                        >
                          log2 Ratio
                        </text>

                        {waterfallBars.map((b, i) => {
                          const x = padL + i * barSlot + (barSlot - barW) / 2;
                          const h = (Math.abs(b.log2_ratio) / maxAbs) * (ph / 2);
                          const isUp = b.log2_ratio >= 0;
                          const y = isUp ? zeroY - h : zeroY;
                          return (
                            <rect
                              key={b.id}
                              x={x}
                              y={y}
                              width={barW}
                              height={Math.max(1.5, h)}
                              rx={1.5}
                              fill={isUp ? '#0F766E' : '#B91C1C'}
                              opacity={0.86}
                            >
                              <title>{`${b.detail_condition || b.condition} (${b.sample || 'N/A'}): log2FC = ${b.log2_ratio.toFixed(2)}, p = ${formatSci(b.p_value)}`}</title>
                            </rect>
                          );
                        })}

                        <text
                          x={padL + pw / 2}
                          y={202}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#64748B"
                        >
                          {waterfallBars.length} of {filteredEvents.length} Quantified Experimental Conditions (hover bars for details)
                        </text>
                      </>
                    );
                  })()}
                </svg>
              </div>

              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Condition / Perturbation</th>
                      <th>Type</th>
                      <th>Sample / Context</th>
                      <th>log2 Ratio</th>
                      <th>p-value</th>
                      <th>PubMed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.slice(0, 60).map((e) => {
                      const isUp = e.log2_ratio >= 0;
                      return (
                        <tr key={e.id}>
                          <td style={{ maxWidth: 320 }}>
                            <div style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>
                              {e.condition}
                            </div>
                            {e.detail_condition && e.detail_condition !== e.condition && (
                              <div className="text-xs text-subtle">{e.detail_condition}</div>
                            )}
                          </td>
                          <td>
                            {e.condition_type ? (
                              <span className="tag">{e.condition_type}</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="text-sm">{e.sample || '—'}</td>
                          <td
                            className="mono"
                            style={{
                              fontWeight: 600,
                              color: isUp ? 'var(--bio-stabilizing)' : 'var(--bio-destabilizing)',
                            }}
                          >
                            {isUp ? '+' : ''}
                            {e.log2_ratio.toFixed(2)}
                          </td>
                          <td className="mono">{formatSci(e.p_value)}</td>
                          <td>
                            {e.pmid ? (
                              <a
                                href={`https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(e.pmid)}/`}
                                target="_blank"
                                rel="noreferrer"
                                className="mono text-xs"
                              >
                                {e.pmid} <ExternalLink size={10} />
                              </a>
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
            </>
          )}
        </div>
      </div>

      {/* Local PTMsigDB Directional Signatures */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              PTMsigDB Directional Signatures ({siteSignatures.length})
            </div>
            <div className="panel-subtitle">
              Curated perturbation, kinase, pathway, and disease phosphorylation signatures (PTMsigDB v1.9.1)
            </div>
          </div>
        </div>
        {siteSignatures.length === 0 ? (
          <div className="state-box">No PTMsigDB signatures curated for this protein.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Signature</th>
                  <th>Category</th>
                  <th>Direction</th>
                </tr>
              </thead>
              <tbody>
                {siteSignatures.slice(0, 80).map((sig, idx) => (
                  <tr key={sig.id || `${sig.signature_name}-${idx}`}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {sig.residue}
                      {sig.position}
                    </td>
                    <td className="mono text-xs">{sig.signature_name}</td>
                    <td>
                      <span className="tag">{sig.category}</span>
                    </td>
                    <td>
                      <span className={`tag ${sig.direction === 'up' ? 'tag-teal' : 'tag-red'}`}>
                        {sig.direction === 'up' ? '↑ Up' : '↓ Down'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
