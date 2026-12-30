import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Play, Sparkles } from 'lucide-react';
import { api, PROCESS_MAP, formatNumber } from '../api';
import { ScoreBar, PillarMiniBars } from '../components/ScoreBadge';

const EXAMPLE_QUERIES = [
  'TP53 S15',
  'SMARCC2 S283',
  'KHSRP T143',
  'TUBB2B S172',
  'CTNNB1 S45',
  'P04637_S392',
].join('\n');

export default function BatchPage() {
  const [inputText, setInputText] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const runBatch = async (textOverride) => {
    const raw = textOverride !== undefined ? textOverride : inputText;
    const queries = raw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (queries.length === 0) return;

    setLoading(true);
    setError(null);
    try {
      const data = await api.batchLookup(queries);
      setResult(data);
    } catch (err) {
      setError(err.message || 'Batch lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const matched = result?.matched || result?.results || result?.sites || [];
  const unmatched = result?.unmatched || [];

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
      'functional_score',
      'w0_mya',
      'spectral_counts',
      'hc_cell_funcs',
      'ppi_reg_count',
      'nearby_pathogenic_variants',
    ];
    const rows = matched.map((m) =>
      headers
        .map((h) => {
          const val = m[h] ?? '';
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
            Batch Phosphosite Lookup
          </h1>
          <p className="text-muted mt-1" style={{ maxWidth: 720 }}>
            Paste a list of gene symbols, UniProt accessions, or site identifiers (e.g.{' '}
            <span className="mono">TP53 S15</span>, <span className="mono">P04637_S392</span>,{' '}
            <span className="mono">TUBB2B S172</span>) to prioritize and export their functional
            annotations in one query.
          </p>
        </div>
      </section>

      <div className="container" style={{ paddingBottom: 40 }}>
        <div className="panel mb-3">
          <div className="panel-header">
            <div className="panel-title">Input Queries (one per line or comma-separated)</div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setInputText(EXAMPLE_QUERIES);
                runBatch(EXAMPLE_QUERIES);
              }}
            >
              <Sparkles size={13} /> Load Benchmark Example
            </button>
          </div>
          <div className="panel-body">
            <textarea
              className="textarea"
              rows={6}
              style={{ width: '100%' }}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={'TP53 S15\nSMARCC2 S283\nKHSRP T143\nTUBB2B S172\nCTNNB1 S45\nP04637_S392'}
            />
            <div className="flex-between mt-2">
              <span className="text-xs text-subtle">
                Supports UniProt_RESPOS, GENE RESPOS, or bare Gene/UniProt identifiers.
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
                  Ranked Batch Results ({matched.length} matched
                  {unmatched.length > 0 ? `, ${unmatched.length} unmatched` : ''})
                </div>
                {unmatched.length > 0 && (
                  <div className="panel-subtitle">
                    Unmatched: <span className="mono">{unmatched.join(', ')}</span>
                  </div>
                )}
              </div>
              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={downloadCsv}
                  disabled={matched.length === 0}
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

            {matched.length === 0 ? (
              <div className="state-box">No matching sites found for the submitted identifiers.</div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Protein</th>
                      <th>Site</th>
                      <th>Functional Score</th>
                      <th>4-Pillar</th>
                      <th>Age (MYA)</th>
                      <th>MS Counts</th>
                      <th>Cellular Functions</th>
                      <th>PPIs</th>
                      <th>Variants</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matched.map((s, idx) => {
                      const hcList = (s.hc_cell_funcs || '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean);
                      return (
                        <tr key={s.site_id || `${s.uniprot}-${s.position}-${idx}`}>
                          <td>
                            <Link
                              to={`/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`}
                              style={{ fontWeight: 600 }}
                            >
                              {s.gene_name || s.uniprot}
                            </Link>
                            <div className="mono text-xs text-subtle">{s.uniprot}</div>
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>
                            <Link
                              to={`/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`}
                            >
                              {s.residue}
                              {s.position}
                            </Link>
                          </td>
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
                                  <span key={slug} className="tag tag-teal">
                                    {PROCESS_MAP[slug]?.short || slug}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-subtle">—</span>
                            )}
                          </td>
                          <td className="mono">{s.ppi_reg_count ?? 0}</td>
                          <td className="mono">
                            {s.nearby_pathogenic_variants > 0 ? (
                              <span className="tag tag-red">{s.nearby_pathogenic_variants}</span>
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
