import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Sparkles, ArrowRight } from 'lucide-react';
import { api, formatSci, getAfkTierMeta, kinaseGroupColor } from '../api';

function extractKinaseFromSignature(sigName) {
  const s = String(sigName || '').trim();
  if (!s.toUpperCase().startsWith('KINASE-')) return null;
  const rest = s.slice(7);
  const parts = rest.split('_');
  const candidate = parts.length > 1 ? parts[parts.length - 1] : rest;
  const clean = candidate.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  return clean || null;
}

export default function RegulationTab({
  uniprot,
  sites = [],
  signatures = [],
  selectedSite,
  onSelectSite,
  onSelectTab,
  // Hoisted protein-level qPTM regulation from useProteinData
  protReg = null,
  protRegLoading = false,
  protRegError = null,
}) {
  const [siteReg, setSiteReg] = useState(null);
  const [siteLoading, setSiteLoading] = useState(false);
  const [siteError, setSiteError] = useState(null);

  const [condFilter, setCondFilter] = useState('');
  const [sigScope, setSigScope] = useState('site'); // 'site' | 'protein'
  const [showAllQptmPills, setShowAllQptmPills] = useState(false);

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

  // Normalize events array (preserving proteome_log2_ratio!)
  const rawEvents = useMemo(() => {
    if (!siteReg) return [];
    const list = siteReg.events || siteReg.regulations || siteReg.data || [];
    if (!Array.isArray(list)) return [];
    return list
      .map((e, idx) => {
        const log2 = Number(e.log2_ratio ?? e.log2Ratio ?? e.log2fc ?? e.ratio ?? 0);
        const rawProt = e.proteome_log2_ratio;
        const protLog2 =
          rawProt !== null && rawProt !== undefined && Number.isFinite(Number(rawProt))
            ? Number(rawProt)
            : null;
        return {
          id: e.id || idx,
          log2_ratio: Number.isFinite(log2) ? log2 : 0,
          proteome_log2_ratio: protLog2,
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

  const waterfallBars = useMemo(() => {
    if (filteredEvents.length <= 36) return filteredEvents;
    const up = filteredEvents.filter((e) => e.log2_ratio >= 0).slice(0, 18);
    const down = filteredEvents.filter((e) => e.log2_ratio < 0).slice(-18);
    return [...up, ...down];
  }, [filteredEvents]);

  // Separate This Site vs All Protein PTMsigDB signatures (NEVER silently fall back!)
  const exactSiteSignatures = useMemo(() => {
    if (!selectedSite) return [];
    return (signatures || []).filter(
      (s) =>
        s.site_id === selectedSite.site_id || Number(s.position) === Number(selectedSite.position)
    );
  }, [signatures, selectedSite]);

  const displayedSignatures = sigScope === 'site' ? exactSiteSignatures : signatures || [];

  const proteinRegSites = useMemo(() => {
    if (!protReg) return [];
    return (
      protReg.phospho_sites ||
      protReg.ptm_sites ||
      protReg.sites ||
      protReg.regulated_sites ||
      []
    );
  }, [protReg]);

  const siteByPos = useMemo(() => {
    const m = new Map();
    for (const s of sites || []) {
      m.set(Number(s.position), s);
    }
    return m;
  }, [sites]);

  const curatedKinases = selectedSite?.curatedKinases || [];
  const afkPred = selectedSite?.afkPrediction || null;
  const afkTierMeta = afkPred ? getAfkTierMeta(afkPred.tier) : null;
  const visibleRegPills = showAllQptmPills ? proteinRegSites : proteinRegSites.slice(0, 18);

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
              Live quantitative phosphoproteomics across drug perturbations, signaling stimuli,
              diseases, and time courses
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
          {protRegLoading && (
            <div className="flex-row text-sm text-muted">
              <span className="spinner" style={{ width: 16, height: 16 }} />
              Fetching protein-level condition summary from qPTM 3.0…
            </div>
          )}
          {protRegError && <div className="error-banner">{protRegError}</div>}
          {!protRegLoading && !protRegError && (
            <div className="flex-row flex-wrap" style={{ gap: 8 }}>
              <span className="tag tag-teal">
                Regulated Phosphosites:{' '}
                <strong className="mono">
                  {Array.isArray(proteinRegSites)
                    ? proteinRegSites.length
                    : protReg?.total_sites ?? '—'}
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
              {visibleRegPills.map((rs, idx) => {
                const pos = Number(rs.position ?? rs.pos);
                const matchSite = siteByPos.get(pos);
                const isSel = selectedSite && Number(selectedSite.position) === pos;
                return (
                  <button
                    key={`${pos}-${idx}`}
                    type="button"
                    className={`btn btn-sm ${isSel ? 'btn-active' : ''}`}
                    onClick={() => matchSite && onSelectSite && onSelectSite(matchSite)}
                    disabled={!matchSite}
                    title={
                      matchSite
                        ? `Inspect qPTM regulation for ${matchSite.residue}${pos}`
                        : `Residue ${pos} not in Ochoa site list`
                    }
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
              {proteinRegSites.length > 18 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowAllQptmPills((v) => !v)}
                >
                  {showAllQptmPills
                    ? 'Show fewer'
                    : `Show all ${proteinRegSites.length} sites`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Candidate Upstream Kinases Bridge Strip */}
      {selectedSite && (
        <div className="kinase-bridge-strip">
          <div className="flex-between flex-wrap" style={{ gap: 10 }}>
            <div className="flex-row flex-wrap" style={{ gap: 8 }}>
              <span className="text-xs" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                <Sparkles
                  size={13}
                  style={{ color: 'var(--accent-primary)', verticalAlign: '-2px', marginRight: 4 }}
                />
                Candidate Upstream Kinases for{' '}
                <span className="mono" style={{ color: 'var(--accent-primary)' }}>
                  {selectedSite.residue}
                  {selectedSite.position}
                </span>
                :
              </span>

              {curatedKinases.slice(0, 4).map((k, idx) => (
                <Link
                  key={`cur-${k.enzyme_uniprot}-${idx}`}
                  to={
                    k.enzyme_uniprot
                      ? `/protein/${encodeURIComponent(k.enzyme_uniprot)}?tab=kinases&mode=downstream`
                      : '#'
                  }
                  className="tag tag-teal"
                  style={{ textDecoration: 'none' }}
                  title="Curated experimental upstream kinase"
                >
                  {k.enzyme_gene || k.enzyme_uniprot}
                </Link>
              ))}

              {afkPred && afkPred.kinases?.length > 0 && (
                <>
                  <span
                    className="tag mono"
                    style={{
                      background: afkTierMeta.bg,
                      borderColor: afkTierMeta.border,
                      color: afkTierMeta.color,
                    }}
                    title="AlphaFold Kinome ETD@10 confidence"
                  >
                    AFK ETD@10 {afkPred.etd10.toFixed(2)}
                  </span>
                  {afkPred.kinases.slice(0, 5).map((k, idx) => (
                    <Link
                      key={`afk-${k.kinase_accession}-${idx}`}
                      to={`/protein/${encodeURIComponent(
                        k.kinase_accession
                      )}?tab=kinases&mode=downstream`}
                      className="btn btn-sm"
                      style={{ padding: '2px 7px', fontSize: '0.73rem', gap: 4 }}
                      title={`AlphaFold Kinome predicted kinase — P(k,s) = ${Number(
                        k.score || 0
                      ).toFixed(2)}`}
                    >
                      <span
                        className="legend-dot"
                        style={{
                          width: 6,
                          height: 6,
                          background: kinaseGroupColor(k.kinase_group),
                          borderRadius: 2,
                        }}
                      />
                      {k.kinase_name || k.kinase_accession}
                      <span className="mono text-subtle">{Number(k.score || 0).toFixed(2)}</span>
                    </Link>
                  ))}
                </>
              )}

              {curatedKinases.length === 0 && !afkPred && (
                <span className="text-xs text-subtle">
                  {selectedSite.residue === 'Y'
                    ? 'pY site (no curated kinases; AlphaFold Kinome covers S/T only)'
                    : 'No curated or AlphaFold Kinome predictions for this site'}
                </span>
              )}
            </div>

            {onSelectTab && (
              <button
                type="button"
                className="dossier-card-link"
                onClick={() => onSelectTab('kinases', { mode: 'upstream' })}
              >
                Kinase Signaling <ArrowRight size={11} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Site-level Waterfall Bar Plot + Conditions Table */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              Condition Regulation Waterfall —{' '}
              <span className="mono" style={{ color: 'var(--accent-primary)' }}>
                {selectedSite
                  ? `${selectedSite.residue}${selectedSite.position}`
                  : 'No site selected'}
              </span>
            </div>
            <div className="panel-subtitle">
              Quantitative <span className="mono">log2(Fold Change)</span> sorted from strongest
              upregulation (teal) to strongest downregulation (vermilion), with total proteome{' '}
              <span className="mono">log2FC</span> when reported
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
              <div className="mt-1">
                Querying qPTM 3.0 for {selectedSite?.residue}
                {selectedSite?.position}…
              </div>
            </div>
          )}

          {!siteLoading && siteError && <div className="error-banner">{siteError}</div>}

          {!siteLoading && !siteError && waterfallBars.length === 0 && (
            <div className="state-box">
              <div className="state-box-title">No Quantitative qPTM Events Found</div>
              No condition-specific regulation records matched this site or filter. Try selecting
              another phosphosite above.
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
                          const protStr =
                            b.proteome_log2_ratio !== null
                              ? `, proteome log2FC = ${
                                  b.proteome_log2_ratio >= 0 ? '+' : ''
                                }${b.proteome_log2_ratio.toFixed(2)}`
                              : '';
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
                              <title>{`${b.detail_condition || b.condition} (${
                                b.sample || 'N/A'
                              }): phospho log2FC = ${b.log2_ratio.toFixed(2)}${protStr}, p = ${formatSci(
                                b.p_value
                              )}`}</title>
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
                          {waterfallBars.length} of {filteredEvents.length} Quantified Experimental
                          Conditions (hover bars for phospho + proteome log2FC)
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
                      <th>Phospho log2FC</th>
                      <th>Proteome log2FC</th>
                      <th>p-value</th>
                      <th>PubMed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEvents.slice(0, 60).map((e) => {
                      const isUp = e.log2_ratio >= 0;
                      return (
                        <tr key={e.id}>
                          <td style={{ maxWidth: 300 }}>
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
                          <td className="mono text-xs text-muted">
                            {e.proteome_log2_ratio !== null
                              ? `${e.proteome_log2_ratio >= 0 ? '+' : ''}${e.proteome_log2_ratio.toFixed(
                                  2
                                )}`
                              : '—'}
                          </td>
                          <td className="mono">{formatSci(e.p_value)}</td>
                          <td>
                            {e.pmid ? (
                              <a
                                href={`https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(
                                  e.pmid
                                )}/`}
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

      {/* Local PTMsigDB Directional Signatures (explicit This Site vs All Protein separation) */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              PTMsigDB Directional Signatures ({displayedSignatures.length})
            </div>
            <div className="panel-subtitle">
              Curated perturbation, kinase, pathway, and disease phosphorylation signatures
              (PTMsigDB v1.9.1) — <span className="mono">KINASE-*</span> entries link to kinase
              substrate profiles
            </div>
          </div>

          <div className="segmented-control" role="group" aria-label="PTMsigDB signature scope">
            <button
              type="button"
              className={`segmented-btn ${sigScope === 'site' ? 'active' : ''}`}
              onClick={() => setSigScope('site')}
            >
              This Site ({selectedSite ? `${selectedSite.residue}${selectedSite.position}` : '—'})
              <span className="segmented-count">{exactSiteSignatures.length}</span>
            </button>
            <button
              type="button"
              className={`segmented-btn ${sigScope === 'protein' ? 'active' : ''}`}
              onClick={() => setSigScope('protein')}
            >
              All Protein
              <span className="segmented-count">{signatures.length}</span>
            </button>
          </div>
        </div>

        {displayedSignatures.length === 0 ? (
          <div className="state-box">
            {sigScope === 'site' && selectedSite ? (
              <>
                No PTMsigDB signatures curated specifically for{' '}
                <strong className="mono">
                  {selectedSite.residue}
                  {selectedSite.position}
                </strong>
                .
                {signatures.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ marginLeft: 10 }}
                    onClick={() => setSigScope('protein')}
                  >
                    View all {signatures.length} protein signatures
                  </button>
                )}
              </>
            ) : (
              'No PTMsigDB signatures curated for this protein.'
            )}
          </div>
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
                {displayedSignatures.slice(0, 80).map((sig, idx) => {
                  const kinaseGene = extractKinaseFromSignature(sig.signature_name);
                  const matchedSite = siteByPos.get(Number(sig.position));
                  return (
                    <tr key={sig.id || `${sig.signature_name}-${idx}`}>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {matchedSite ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm mono"
                            style={{
                              padding: '1px 4px',
                              fontWeight: 700,
                              color: 'var(--accent-primary)',
                            }}
                            onClick={() => onSelectSite?.(matchedSite)}
                          >
                            {sig.residue}
                            {sig.position}
                          </button>
                        ) : (
                          <span>
                            {sig.residue}
                            {sig.position}
                          </span>
                        )}
                      </td>
                      <td className="mono text-xs">
                        {kinaseGene ? (
                          <Link
                            to={`/protein/${encodeURIComponent(
                              kinaseGene
                            )}?tab=kinases&mode=downstream`}
                            style={{ fontWeight: 600 }}
                            title={`Open ${kinaseGene} downstream substrates`}
                          >
                            {sig.signature_name}
                          </Link>
                        ) : (
                          sig.signature_name
                        )}
                      </td>
                      <td>
                        <span className="tag">{sig.category}</span>
                      </td>
                      <td>
                        <span className={`tag ${sig.direction === 'up' ? 'tag-teal' : 'tag-red'}`}>
                          {sig.direction === 'up' ? '↑ Up' : '↓ Down'}
                        </span>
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
