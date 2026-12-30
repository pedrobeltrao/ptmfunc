import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Download, Play, Sparkles, ArrowUpDown, Trash2 } from 'lucide-react';
import { api, PROCESS_MAP, formatNumber } from '../api';
import { ScoreBar, PillarMiniBars } from '../components/ScoreBadge';

const STORAGE_INPUT_KEY = 'ptmfunc_batch_input';
const STORAGE_RESULT_KEY = 'ptmfunc_batch_result';

const EXAMPLE_QUERIES = [
  'TP53\tpS15\t2.45',
  'SMARCC2\tS283\t1.82',
  'KHSRP_T143_M1\t-1.64',
  'TUBB2B\tS172\t-2.10',
  'CTNNB1\tS45\t0.95',
  'P04637-1_S392\t1.40',
].join('\n');

const HEADER_TOKENS = new Set([
  'gene',
  'gene_name',
  'protein',
  'uniprot',
  'accession',
  'site',
  'site_id',
  'site_key',
  'phosphosite',
  'id',
]);

const SITE_COL_RE = /^[pP]?[STYsty]\d+(?:_[A-Za-z0-9]+)?$/;
const NUM_COL_RE = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function splitBatchInput(raw) {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const queries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Skip obvious TSV/CSV header on the first line
    if (i === 0 && (line.includes('\t') || line.includes(','))) {
      const cols = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim());
      if (
        cols.length >= 2 &&
        HEADER_TOKENS.has(cols[0].toLowerCase()) &&
        !SITE_COL_RE.test(cols[1]) &&
        !NUM_COL_RE.test(cols[1])
      ) {
        continue;
      }
    }

    // Tab-separated line: always keep intact as one multi-column record
    if (line.includes('\t')) {
      queries.push(line);
      continue;
    }

    // Comma or semicolon line: distinguish CSV record ("TP53,S15,2.45" or "P04637_S15,-1.8")
    // from a flat list of multiple queries ("TP53 S15, SMARCC2 S283")
    if (line.includes(',') || line.includes(';')) {
      if (line.includes(',') && !line.includes(';')) {
        const cols = line.split(',').map((c) => c.trim()).filter(Boolean);
        if (
          cols.length >= 2 &&
          cols.length <= 5 &&
          (SITE_COL_RE.test(cols[1]) || /^\d+$/.test(cols[1]) || NUM_COL_RE.test(cols[1]))
        ) {
          queries.push(line);
          continue;
        }
      }
      const parts = line
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      queries.push(...parts);
      continue;
    }

    queries.push(line);
  }
  return queries;
}

function readStorageJson(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function readStorageString(key, fallback) {
  try {
    const val = sessionStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function formatPpiDirArrows(flags) {
  const f = Number(flags) || 0;
  const stab = (f & 1) !== 0;
  const destab = (f & 2) !== 0;
  if (stab && destab) return { arrows: ' ↑↓', title: 'Stabilizing & destabilizing PPIs' };
  if (stab) return { arrows: ' ↑', title: 'Stabilizing PPI regulation (β > 0)' };
  if (destab) return { arrows: ' ↓', title: 'Destabilizing PPI regulation (β < 0)' };
  return { arrows: '', title: 'View regulated PPIs' };
}

function formatPpiDirectionLabel(flags) {
  const f = Number(flags) || 0;
  const stab = (f & 1) !== 0;
  const destab = (f & 2) !== 0;
  if (stab && destab) return 'mixed';
  if (stab) return 'stabilizing';
  if (destab) return 'destabilizing';
  return 'none';
}

export default function BatchPage() {
  const [inputText, setInputText] = useState(() => readStorageString(STORAGE_INPUT_KEY, ''));
  const [result, setResult] = useState(() => readStorageJson(STORAGE_RESULT_KEY, null));
  const [sortBy, setSortBy] = useState('functional_score');
  const [sortDir, setSortDir] = useState('desc');
  const [kpiFilter, setKpiFilter] = useState(null); // null | 'high' | 'hc' | 'ppi' | 'kinase' | 'variant'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_INPUT_KEY, inputText);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [inputText]);

  useEffect(() => {
    try {
      if (result) {
        sessionStorage.setItem(STORAGE_RESULT_KEY, JSON.stringify(result));
      } else {
        sessionStorage.removeItem(STORAGE_RESULT_KEY);
      }
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [result]);

  const runBatch = async (textOverride) => {
    const raw = textOverride !== undefined ? textOverride : inputText;
    const queries = splitBatchInput(raw);
    if (queries.length === 0) return;

    setLoading(true);
    setError(null);
    try {
      const data = await api.batchLookup(queries);
      setResult(data);
      setKpiFilter(null);
      setSortBy('functional_score');
      setSortDir('desc');
    } catch (err) {
      setError(err.message || 'Batch lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const clearSession = () => {
    setInputText('');
    setResult(null);
    setKpiFilter(null);
    setError(null);
  };

  const matched = result?.matched || result?.results || result?.sites || [];
  const unmatched = result?.unmatched || [];

  const hasUserLog2fc = useMemo(
    () => matched.some((m) => m.user_log2fc !== null && m.user_log2fc !== undefined),
    [matched]
  );

  const summary = useMemo(() => {
    let highScoring = 0;
    let hcCellFunc = 0;
    let ppiReg = 0;
    let curatedKinase = 0;
    let pathVariant = 0;

    for (const s of matched) {
      if (s.functional_score !== null && s.functional_score !== undefined && Number(s.functional_score) >= 0.5) {
        highScoring += 1;
      }
      if (s.has_hc_cell_func || (s.hc_cell_funcs && String(s.hc_cell_funcs).trim().length > 0)) {
        hcCellFunc += 1;
      }
      if ((s.ppi_reg_count ?? 0) > 0) ppiReg += 1;
      if ((s.kinase_count ?? 0) > 0) curatedKinase += 1;
      if ((s.nearby_pathogenic_variants ?? 0) > 0) pathVariant += 1;
    }

    const totalQueries = result?.total_queries ?? matched.length + unmatched.length;
    const matchedQueries = Math.max(0, totalQueries - unmatched.length);

    return {
      matchedSites: matched.length,
      matchedQueries,
      totalQueries,
      highScoring,
      hcCellFunc,
      ppiReg,
      curatedKinase,
      pathVariant,
    };
  }, [matched, unmatched, result]);

  const sortedMatched = useMemo(() => {
    const filtered = kpiFilter
      ? matched.filter((s) => {
          if (kpiFilter === 'high') {
            return (
              s.functional_score !== null &&
              s.functional_score !== undefined &&
              Number(s.functional_score) >= 0.5
            );
          }
          if (kpiFilter === 'hc') {
            return Boolean(
              s.has_hc_cell_func || (s.hc_cell_funcs && String(s.hc_cell_funcs).trim().length > 0)
            );
          }
          if (kpiFilter === 'ppi') return (s.ppi_reg_count ?? 0) > 0;
          if (kpiFilter === 'kinase') return (s.kinase_count ?? 0) > 0;
          if (kpiFilter === 'variant') return (s.nearby_pathogenic_variants ?? 0) > 0;
          return true;
        })
      : matched;

    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    const isStringCol = sortBy === 'gene_name' || sortBy === 'uniprot';

    arr.sort((a, b) => {
      const av = a[sortBy];
      const bv = b[sortBy];
      const aNull = av === null || av === undefined || av === '' || (!isStringCol && Number.isNaN(Number(av)));
      const bNull = bv === null || bv === undefined || bv === '' || (!isStringCol && Number.isNaN(Number(bv)));
      if (aNull && bNull) {
        const ua = String(a.uniprot || '');
        const ub = String(b.uniprot || '');
        if (ua !== ub) return ua < ub ? -1 : 1;
        return (a.position || 0) - (b.position || 0);
      }
      if (aNull) return 1;
      if (bNull) return -1;
      if (isStringCol) {
        const cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return cmp * dir;
      } else {
        const diff = Number(av) - Number(bv);
        if (diff !== 0) return diff * dir;
      }
      const ua = String(a.uniprot || '');
      const ub = String(b.uniprot || '');
      if (ua !== ub) return ua < ub ? -1 : 1;
      return (a.position || 0) - (b.position || 0);
    });
    return arr;
  }, [matched, kpiFilter, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'gene_name' || col === 'position' ? 'asc' : 'desc');
    }
  };

  const toggleKpiFilter = (key) => {
    setKpiFilter((prev) => (prev === key ? null : key));
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ptmfunc_batch_results.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = () => {
    const headers = [
      'query',
      'gene_name',
      'uniprot',
      'residue',
      'position',
      ...(hasUserLog2fc ? ['user_log2fc'] : []),
      'functional_score',
      'w0_mya',
      'spectral_counts',
      'hc_cell_funcs',
      'ppi_reg_count',
      'ppi_direction',
      'kinase_count',
      'is_known_psp',
      'is_hotspot',
      'is_interface',
      'nearby_pathogenic_variants',
    ];
    const rows = sortedMatched.map((m) =>
      headers
        .map((h) => {
          const val = h === 'ppi_direction' ? formatPpiDirectionLabel(m.ppi_dir_flags) : m[h] ?? '';
          const str = String(val).replace(/"/g, '""');
          return `"${str}"`;
        })
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ptmfunc_batch_results.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <section className="page-header-band">
        <div className="container">
          <h1 className="serif-heading" style={{ fontSize: '1.8rem' }}>
            Batch Phosphosite Triage &amp; Lookup
          </h1>
          <p className="text-muted mt-1" style={{ maxWidth: 780 }}>
            Paste a phosphoproteomics hit list in standard MS formats (e.g.{' '}
            <span className="mono">TP53 pS15</span>, <span className="mono">KHSRP_T143_M1</span>,{' '}
            <span className="mono">P04637-1_S392</span>, or TSV/CSV with an optional{' '}
            <span className="mono">log2FC</span> column) to rank and triage functional
            phosphorylation sites.
          </p>
        </div>
      </section>

      <div className="container" style={{ paddingBottom: 40 }}>
        <div className="panel mb-3">
          <div className="panel-header">
            <div className="panel-title">Input Queries (one per line, TSV/CSV, or comma-separated)</div>
            <div className="flex-row">
              {(inputText || result) && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearSession}>
                  <Trash2 size={13} /> Clear
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setInputText(EXAMPLE_QUERIES);
                  runBatch(EXAMPLE_QUERIES);
                }}
              >
                <Sparkles size={13} /> Load MS Benchmark Example
              </button>
            </div>
          </div>
          <div className="panel-body">
            <textarea
              className="textarea"
              rows={6}
              style={{ width: '100%' }}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                'TP53\tpS15\t2.45\nKHSRP_T143_M1\t-1.64\nP04637-1_S392\nSMARCC2 S283\nTUBB2B S172'
              }
            />
            <div className="flex-between mt-2" style={{ flexWrap: 'wrap', gap: 10 }}>
              <span className="text-xs text-subtle">
                Supports <span className="mono">TP53 pS15</span>, MaxQuant{' '}
                <span className="mono">KHSRP_T143_M1</span>, UniProt isoforms{' '}
                <span className="mono">P04637-1_S15</span>, bare Gene/UniProt, or TSV/CSV with{' '}
                <span className="mono">log2FC</span>.
              </span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => runBatch()}
                disabled={loading || !inputText.trim()}
              >
                <Play size={14} /> {loading ? 'Prioritizing…' : 'Run Batch Lookup'}
              </button>
            </div>
          </div>
        </div>

        {error && <div className="error-banner mb-3">{error}</div>}

        {result && (
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  Ranked Batch Results (
                  {kpiFilter
                    ? `${formatNumber(sortedMatched.length)} of ${formatNumber(matched.length)} matched`
                    : `${formatNumber(matched.length)} matched`}
                  {unmatched.length > 0 ? `, ${formatNumber(unmatched.length)} unmatched` : ''})
                </div>
                {unmatched.length > 0 && (
                  <div className="panel-subtitle">
                    Unmatched: <span className="mono">{unmatched.join(', ')}</span>
                  </div>
                )}
              </div>
              <div className="flex-row">
                {kpiFilter && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setKpiFilter(null)}
                  >
                    Clear Filter
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={downloadCsv}
                  disabled={sortedMatched.length === 0}
                >
                  <Download size={13} /> CSV
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={downloadJson}
                  disabled={matched.length === 0}
                >
                  <Download size={13} /> JSON
                </button>
              </div>
            </div>

            {/* Interactive Batch Summary Strip (clickable KPI filter toggles) */}
            <div className="batch-summary-strip" role="group" aria-label="Filter batch results by summary metric">
              {[
                {
                  key: null,
                  val: `${formatNumber(summary.matchedQueries)} / ${formatNumber(summary.totalQueries)}`,
                  lbl: `Matched Queries (${formatNumber(summary.matchedSites)} sites)`,
                  title: 'Show all matched sites',
                },
                {
                  key: 'high',
                  val: formatNumber(summary.highScoring),
                  lbl: 'High-Scoring (≥ 0.5)',
                  title: 'Filter to sites with Functional Score ≥ 0.5 (click again to clear)',
                },
                {
                  key: 'hc',
                  val: formatNumber(summary.hcCellFunc),
                  lbl: 'HC Cell Func',
                  title: 'Filter to High-Confidence (FPR < 5%) cellular function sites (click again to clear)',
                },
                {
                  key: 'ppi',
                  val: formatNumber(summary.ppiReg),
                  lbl: 'PPI-Regulating',
                  title: 'Filter to PPI-regulating phosphosites (click again to clear)',
                },
                {
                  key: 'kinase',
                  val: formatNumber(summary.curatedKinase),
                  lbl: 'Curated Kinase',
                  title: 'Filter to sites with curated upstream kinases (click again to clear)',
                },
                {
                  key: 'variant',
                  val: formatNumber(summary.pathVariant),
                  lbl: 'Pathogenic Variant',
                  title: 'Filter to sites with nearby pathogenic variants (±7 aa, click again to clear)',
                },
              ].map((kpi) => {
                const isActive = kpi.key === null ? kpiFilter === null : kpiFilter === kpi.key;
                return (
                  <button
                    key={kpi.key ?? 'all'}
                    type="button"
                    className="batch-summary-item"
                    aria-pressed={isActive}
                    title={kpi.title}
                    onClick={() => (kpi.key === null ? setKpiFilter(null) : toggleKpiFilter(kpi.key))}
                    style={{
                      textAlign: 'left',
                      border: 'none',
                      cursor: 'pointer',
                      width: '100%',
                      transition: 'background 0.15s ease, box-shadow 0.15s ease',
                      background: isActive ? '#F0FDFA' : 'var(--bg-canvas)',
                      boxShadow: isActive ? 'inset 0 -2.5px 0 var(--accent-primary)' : 'none',
                    }}
                  >
                    <div
                      className="batch-summary-val"
                      style={isActive ? { color: 'var(--accent-primary)' } : undefined}
                    >
                      {kpi.val}
                    </div>
                    <div className="batch-summary-lbl">{kpi.lbl}</div>
                  </button>
                );
              })}
            </div>

            {matched.length === 0 ? (
              <div className="state-box">No matching sites found for the submitted identifiers.</div>
            ) : sortedMatched.length === 0 ? (
              <div className="state-box">
                No matched sites in this batch satisfy the selected summary filter.
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th className="sortable" onClick={() => toggleSort('gene_name')}>
                        Protein <ArrowUpDown size={11} />
                      </th>
                      <th className="sortable" onClick={() => toggleSort('position')}>
                        Site <ArrowUpDown size={11} />
                      </th>
                      {hasUserLog2fc && (
                        <th className="sortable" onClick={() => toggleSort('user_log2fc')}>
                          User log2FC <ArrowUpDown size={11} />
                        </th>
                      )}
                      <th className="sortable" onClick={() => toggleSort('functional_score')}>
                        Functional Score <ArrowUpDown size={11} />
                      </th>
                      <th>4-Pillar</th>
                      <th className="sortable" onClick={() => toggleSort('w0_mya')}>
                        Age (MYA) <ArrowUpDown size={11} />
                      </th>
                      <th className="sortable" onClick={() => toggleSort('spectral_counts')}>
                        MS Counts <ArrowUpDown size={11} />
                      </th>
                      <th>Cellular Functions</th>
                      <th className="sortable" onClick={() => toggleSort('ppi_reg_count')}>
                        PPIs <ArrowUpDown size={11} />
                      </th>
                      <th className="sortable" onClick={() => toggleSort('kinase_count')}>
                        Kinases <ArrowUpDown size={11} />
                      </th>
                      <th>Context</th>
                      <th
                        className="sortable"
                        onClick={() => toggleSort('nearby_pathogenic_variants')}
                      >
                        Variants <ArrowUpDown size={11} />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedMatched.map((s, idx) => {
                      const hcList = (s.hc_cell_funcs || '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean);
                      const protBase = `/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`;
                      const ppiDir = formatPpiDirArrows(s.ppi_dir_flags);
                      const hasContext =
                        Boolean(s.is_known_psp) ||
                        Boolean(s.is_hotspot) ||
                        Boolean(s.is_interface);

                      return (
                        <tr key={s.site_id || `${s.uniprot}-${s.position}-${idx}`}>
                          <td>
                            <Link to={protBase} style={{ fontWeight: 600 }}>
                              {s.gene_name || s.uniprot}
                            </Link>
                            <div className="mono text-xs text-subtle">{s.uniprot}</div>
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>
                            <Link to={protBase}>
                              {s.residue}
                              {s.position}
                            </Link>
                          </td>
                          {hasUserLog2fc && (
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {s.user_log2fc !== null && s.user_log2fc !== undefined ? (
                                <span
                                  style={{
                                    color:
                                      s.user_log2fc > 0
                                        ? '#0F766E'
                                        : s.user_log2fc < 0
                                        ? '#B91C1C'
                                        : 'var(--ink-muted)',
                                  }}
                                >
                                  {s.user_log2fc > 0 ? '+' : ''}
                                  {Number(s.user_log2fc).toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-subtle">—</span>
                              )}
                            </td>
                          )}
                          <td>
                            <ScoreBar score={s.functional_score} />
                          </td>
                          <td>
                            <PillarMiniBars site={s} />
                          </td>
                          <td className="mono">
                            {s.w0_mya !== null && s.w0_mya !== undefined
                              ? Math.round(s.w0_mya)
                              : '—'}
                          </td>
                          <td className="mono">{formatNumber(s.spectral_counts)}</td>
                          <td>
                            {hcList.length > 0 ? (
                              <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                                {hcList.map((slug) => (
                                  <Link
                                    key={slug}
                                    to={`/explore?process=${encodeURIComponent(slug)}&hc_only=1`}
                                    className="tag tag-teal tag-link"
                                    title={`Explore ${PROCESS_MAP[slug]?.label || slug} (HC)`}
                                  >
                                    {PROCESS_MAP[slug]?.short || slug}
                                  </Link>
                                ))}
                              </div>
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="mono">
                            {s.ppi_reg_count > 0 ? (
                              <Link
                                to={`${protBase}&tab=ppi`}
                                className="tag tag-blue tag-link"
                                title={ppiDir.title}
                              >
                                {s.ppi_reg_count}
                                {ppiDir.arrows}
                              </Link>
                            ) : (
                              '0'
                            )}
                          </td>
                          <td className="mono">
                            {s.kinase_count > 0 ? (
                              <Link
                                to={`${protBase}&tab=kinases`}
                                className="tag tag-amber tag-link"
                                title="View upstream kinases"
                              >
                                {s.kinase_count}
                              </Link>
                            ) : (
                              '0'
                            )}
                          </td>
                          <td>
                            {hasContext ? (
                              <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                                {Boolean(s.is_known_psp) && <span className="tag tag-teal">PSP</span>}
                                {Boolean(s.is_hotspot) && (
                                  <span className="tag tag-amber">Hotspot</span>
                                )}
                                {Boolean(s.is_interface) && (
                                  <span className="tag tag-blue">Interface</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="mono">
                            {s.nearby_pathogenic_variants > 0 ? (
                              <Link
                                to={`${protBase}&tab=variants`}
                                className="tag tag-red tag-link"
                                title="View nearby pathogenic variants"
                              >
                                {s.nearby_pathogenic_variants}
                              </Link>
                            ) : (
                              '0'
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
        )}
      </div>
    </div>
  );
}
