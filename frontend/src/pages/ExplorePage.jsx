import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, RotateCcw, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { api, CELLULAR_PROCESSES, PROCESS_MAP, formatNumber } from '../api';
import { ScoreBar, PillarMiniBars } from '../components/ScoreBadge';

const INITIAL_FILTERS = {
  species_id: 9606,
  ptm_type_id: 'phosphorylation',
  q: '',
  min_score: '',
  max_score: '',
  residue: '',
  process: '',
  hc_only: false,
  has_ppi: false,
  ppi_direction: '',
  hotspot_only: false,
  interface_only: false,
  has_variant: false,
  psp_only: false,
  sort_by: 'functional_score',
  sort_dir: 'desc',
  page: 1,
  page_size: 50,
};

export default function ExplorePage() {
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState(() => ({
    ...INITIAL_FILTERS,
    q: searchParams.get('q') || '',
  }));
  const [result, setResult] = useState({ items: [], total: 0, page: 1, page_size: 50 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async (f) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.explore(f);
      const items = res.items || res.sites || res.results || [];
      setResult({
        items,
        total: res.total ?? items.length,
        page: res.page ?? f.page,
        page_size: res.page_size ?? f.page_size,
      });
    } catch (err) {
      setError(err.message || 'Failed to query global site explorer.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData(filters);
    }, 180);
    return () => clearTimeout(timer);
  }, [filters, loadData]);

  const updateFilter = (patch) => {
    setFilters((prev) => ({ ...prev, ...patch, page: patch.page ?? 1 }));
  };

  const toggleSort = (col) => {
    setFilters((prev) => ({
      ...prev,
      sort_by: col,
      sort_dir: prev.sort_by === col && prev.sort_dir === 'desc' ? 'asc' : 'desc',
      page: 1,
    }));
  };

  const [exporting, setExporting] = useState(false);

  const totalPages = Math.max(1, Math.ceil((result.total || 0) / (result.page_size || 50)));

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await api.exportExploreCsv({ ...filters, page: undefined, page_size: undefined });
    } catch (err) {
      setError(err.message || 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="container">
      <div className="explore-layout">
        {/* Left Filter Sidebar */}
        <aside className="panel filter-sidebar">
          <div className="flex-between mb-3">
            <strong style={{ fontSize: '0.92rem' }}>Filter Sites</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setFilters(INITIAL_FILTERS)}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          <div className="filter-group">
            <label className="filter-label">Species &amp; PTM Type</label>
            <select className="select" style={{ width: '100%', marginBottom: 6 }} value={9606} disabled>
              <option value={9606}>Homo sapiens (Active)</option>
            </select>
            <select className="select" style={{ width: '100%' }} value="phosphorylation" disabled>
              <option value="phosphorylation">Phosphorylation S/T/Y (Active)</option>
            </select>
          </div>

          <div className="filter-group">
            <label className="filter-label" htmlFor="explore-q">
              Gene / UniProt Search
            </label>
            <input
              id="explore-q"
              type="text"
              className="input"
              style={{ width: '100%' }}
              placeholder="e.g. TP53, MAPK, P04637"
              value={filters.q}
              onChange={(e) => updateFilter({ q: e.target.value })}
            />
          </div>

          <div className="filter-group">
            <label className="filter-label">
              Functional Score Range ({filters.min_score || '0.00'} – {filters.max_score || '1.00'})
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="number"
                min="0"
                max="1"
                step="0.05"
                className="input mono"
                style={{ width: '50%', fontSize: '0.8rem' }}
                placeholder="Min 0.0"
                value={filters.min_score}
                onChange={(e) => updateFilter({ min_score: e.target.value })}
              />
              <input
                type="number"
                min="0"
                max="1"
                step="0.05"
                className="input mono"
                style={{ width: '50%', fontSize: '0.8rem' }}
                placeholder="Max 1.0"
                value={filters.max_score}
                onChange={(e) => updateFilter({ max_score: e.target.value })}
              />
            </div>
            <input
              type="range"
              min="0"
              max="0.95"
              step="0.05"
              style={{ width: '100%', marginTop: 8, accentColor: 'var(--accent-primary)' }}
              value={filters.min_score === '' ? 0 : Number(filters.min_score)}
              onChange={(e) =>
                updateFilter({ min_score: Number(e.target.value) === 0 ? '' : e.target.value })
              }
              aria-label="Minimum functional score slider"
            />
          </div>

          <div className="filter-group">
            <label className="filter-label">Modified Residue</label>
            <div className="residue-toggle-group">
              {['', 'S', 'T', 'Y'].map((res) => (
                <button
                  key={res || 'all'}
                  type="button"
                  className={`btn btn-sm ${filters.residue === res ? 'btn-active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => updateFilter({ residue: res })}
                >
                  {res || 'All'}
                </button>
              ))}
            </div>
          </div>

          <div className="filter-group">
            <label className="filter-label" htmlFor="explore-process">
              Cellular Process (van Gerwen 2026)
            </label>
            <select
              id="explore-process"
              className="select"
              style={{ width: '100%', marginBottom: 8 }}
              value={filters.process}
              onChange={(e) => updateFilter({ process: e.target.value })}
            >
              <option value="">Any Cellular Process</option>
              {CELLULAR_PROCESSES.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.label}
                </option>
              ))}
            </select>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.hc_only}
                onChange={(e) => updateFilter({ hc_only: e.target.checked })}
              />
              High-Confidence (FPR &lt; 5%) only
            </label>
          </div>

          <div className="filter-group">
            <label className="filter-label">PPI Regulation (Ogata 2026)</label>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.has_ppi}
                onChange={(e) => updateFilter({ has_ppi: e.target.checked })}
              />
              Has Regulated PPI
            </label>
            <select
              className="select"
              style={{ width: '100%' }}
              value={filters.ppi_direction}
              onChange={(e) =>
                updateFilter({
                  ppi_direction: e.target.value,
                  has_ppi: e.target.value ? true : filters.has_ppi,
                })
              }
            >
              <option value="">Any Direction</option>
              <option value="stabilizing">Stabilizing (β &gt; 0)</option>
              <option value="destabilizing">Destabilizing (β &lt; 0)</option>
            </select>
          </div>

          <div className="filter-group">
            <label className="filter-label">Structure, Disease &amp; Curated</label>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.hotspot_only}
                onChange={(e) => updateFilter({ hotspot_only: e.target.checked })}
              />
              Structural Hotspot
            </label>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.interface_only}
                onChange={(e) => updateFilter({ interface_only: e.target.checked })}
              />
              PPI Structural Interface
            </label>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.has_variant}
                onChange={(e) => updateFilter({ has_variant: e.target.checked })}
              />
              Pathogenic Variant (±7 aa)
            </label>
            <label className="filter-checkbox">
              <input
                type="checkbox"
                checked={filters.psp_only}
                onChange={(e) => updateFilter({ psp_only: e.target.checked })}
              />
              Known PSP Regulatory
            </label>
          </div>
        </aside>

        {/* Right Results Table */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h1 className="serif-heading" style={{ fontSize: '1.35rem' }}>
                Global Phosphosite Explorer
              </h1>
              <div className="panel-subtitle">
                {loading
                  ? 'Querying database…'
                  : `${formatNumber(result.total)} matching human phosphosites`}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleExportCsv}
              disabled={exporting || loading || result.total === 0}
            >
              <Download size={13} /> {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>

          {error && (
            <div className="panel-body">
              <div className="error-banner">{error}</div>
            </div>
          )}

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Protein</th>
                  <th className="sortable" onClick={() => toggleSort('position')}>
                    Site <ArrowUpDown size={11} />
                  </th>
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
                  <th>Annotations</th>
                </tr>
              </thead>
              <tbody>
                {!loading && result.items.length === 0 && (
                  <tr>
                    <td colSpan={9}>
                      <div className="state-box">
                        No phosphosites match the current filter criteria.
                      </div>
                    </td>
                  </tr>
                )}
                {result.items.map((s) => {
                  const hcList = (s.hc_cell_funcs || '')
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean);
                  return (
                    <tr key={s.site_id || `${s.uniprot}_${s.position}`}>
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
                        <Link to={`/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`}>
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
                        {s.w0_mya !== null && s.w0_mya !== undefined ? Math.round(s.w0_mya) : '—'}
                      </td>
                      <td className="mono">{formatNumber(s.spectral_counts)}</td>
                      <td>
                        {hcList.length > 0 ? (
                          <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                            {hcList.slice(0, 2).map((slug) => (
                              <span key={slug} className="tag tag-teal">
                                {PROCESS_MAP[slug]?.short || slug}
                              </span>
                            ))}
                            {hcList.length > 2 && (
                              <span className="text-xs text-subtle">+{hcList.length - 2}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                      <td className="mono">
                        {s.ppi_reg_count > 0 ? (
                          <span className="tag tag-blue">{s.ppi_reg_count}</span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td>
                        <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                          {Boolean(s.is_known_psp) && <span className="tag tag-teal">PSP</span>}
                          {Boolean(s.is_hotspot) && <span className="tag tag-amber">Hotspot</span>}
                          {s.nearby_pathogenic_variants > 0 && (
                            <span className="tag tag-red">
                              {s.nearby_pathogenic_variants} Var
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <span>
              Page <strong className="mono">{result.page}</strong> of{' '}
              <strong className="mono">{totalPages}</strong> ({formatNumber(result.total)} total
              sites)
            </span>
            <div className="flex-row">
              <button
                type="button"
                className="btn btn-sm"
                disabled={filters.page <= 1 || loading}
                onClick={() => updateFilter({ page: filters.page - 1 })}
              >
                <ChevronLeft size={13} /> Previous
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={filters.page >= totalPages || loading}
                onClick={() => updateFilter({ page: filters.page + 1 })}
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
