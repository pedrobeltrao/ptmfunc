import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Download,
  RotateCcw,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  X,
} from 'lucide-react';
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
  has_kinase: false,
  psp_only: false,
  sort_by: 'functional_score',
  sort_dir: 'desc',
  page: 1,
  page_size: 50,
};

function parseBoolParam(val) {
  return val === '1' || val === 'true';
}

function filtersFromSearchParams(sp) {
  const pageNum = parseInt(sp.get('page'), 10);
  return {
    ...INITIAL_FILTERS,
    q: sp.get('q') || '',
    min_score: sp.get('min_score') || '',
    max_score: sp.get('max_score') || '',
    residue: sp.get('residue') || '',
    process: sp.get('process') || '',
    hc_only: parseBoolParam(sp.get('hc_only')),
    has_ppi: parseBoolParam(sp.get('has_ppi')),
    ppi_direction: sp.get('ppi_direction') || '',
    hotspot_only: parseBoolParam(sp.get('hotspot_only')),
    interface_only: parseBoolParam(sp.get('interface_only')),
    has_variant: parseBoolParam(sp.get('has_variant')),
    has_kinase: parseBoolParam(sp.get('has_kinase')),
    psp_only: parseBoolParam(sp.get('psp_only')),
    sort_by: sp.get('sort_by') || 'functional_score',
    sort_dir: sp.get('sort_dir') === 'asc' ? 'asc' : 'desc',
    page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
  };
}

function filtersToSearchParams(f) {
  const sp = new URLSearchParams();
  if (f.q) sp.set('q', f.q);
  if (f.min_score !== '' && f.min_score !== null && f.min_score !== undefined) {
    sp.set('min_score', String(f.min_score));
  }
  if (f.max_score !== '' && f.max_score !== null && f.max_score !== undefined) {
    sp.set('max_score', String(f.max_score));
  }
  if (f.residue) sp.set('residue', f.residue);
  if (f.process) sp.set('process', f.process);
  if (f.hc_only) sp.set('hc_only', '1');
  if (f.has_ppi) sp.set('has_ppi', '1');
  if (f.ppi_direction) sp.set('ppi_direction', f.ppi_direction);
  if (f.hotspot_only) sp.set('hotspot_only', '1');
  if (f.interface_only) sp.set('interface_only', '1');
  if (f.has_variant) sp.set('has_variant', '1');
  if (f.has_kinase) sp.set('has_kinase', '1');
  if (f.psp_only) sp.set('psp_only', '1');
  if (f.sort_by && f.sort_by !== 'functional_score') sp.set('sort_by', f.sort_by);
  if (f.sort_dir && f.sort_dir !== 'desc') sp.set('sort_dir', f.sort_dir);
  if (f.page && f.page > 1) sp.set('page', String(f.page));
  return sp;
}

export default function ExplorePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState(() => filtersFromSearchParams(searchParams));
  const [result, setResult] = useState({ items: [], total: 0, page: 1, page_size: 50 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const spKey = searchParams.toString();

  // Sync URL -> state on Back/Forward or external Link navigation
  useEffect(() => {
    const parsed = filtersFromSearchParams(searchParams);
    setFilters((prev) => {
      if (filtersToSearchParams(prev).toString() === filtersToSearchParams(parsed).toString()) {
        return prev;
      }
      return parsed;
    });
  }, [spKey]);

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

  const applyFilters = (next) => {
    setFilters(next);
    const nextSp = filtersToSearchParams(next);
    if (nextSp.toString() !== searchParams.toString()) {
      setSearchParams(nextSp, { replace: true });
    }
  };

  const updateFilter = (patch) => {
    applyFilters({ ...filters, ...patch, page: patch.page ?? 1 });
  };

  const toggleSort = (col) => {
    applyFilters({
      ...filters,
      sort_by: col,
      sort_dir: filters.sort_by === col && filters.sort_dir === 'desc' ? 'asc' : 'desc',
      page: 1,
    });
  };

  const [exporting, setExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeFilterChips = useMemo(() => {
    const chips = [];
    if (filters.q) chips.push({ key: 'q', label: `Search: ${filters.q}`, clear: { q: '' } });
    if (filters.min_score !== '')
      chips.push({ key: 'min_score', label: `Score ≥ ${filters.min_score}`, clear: { min_score: '' } });
    if (filters.max_score !== '')
      chips.push({ key: 'max_score', label: `Score ≤ ${filters.max_score}`, clear: { max_score: '' } });
    if (filters.residue)
      chips.push({ key: 'residue', label: `Residue: ${filters.residue}`, clear: { residue: '' } });
    if (filters.process)
      chips.push({
        key: 'process',
        label: `Process: ${PROCESS_MAP[filters.process]?.short || filters.process}`,
        clear: { process: '' },
      });
    if (filters.hc_only)
      chips.push({ key: 'hc_only', label: 'HC Cell Func (FPR < 5%)', clear: { hc_only: false } });
    if (filters.has_ppi)
      chips.push({
        key: 'has_ppi',
        label: filters.ppi_direction ? `PPI (${filters.ppi_direction})` : 'Has PPI',
        clear: { has_ppi: false, ppi_direction: '' },
      });
    if (filters.hotspot_only)
      chips.push({ key: 'hotspot_only', label: 'Hotspot', clear: { hotspot_only: false } });
    if (filters.interface_only)
      chips.push({ key: 'interface_only', label: 'PPI Interface', clear: { interface_only: false } });
    if (filters.has_variant)
      chips.push({ key: 'has_variant', label: 'Pathogenic Variant', clear: { has_variant: false } });
    if (filters.has_kinase)
      chips.push({ key: 'has_kinase', label: 'Has Curated Kinase', clear: { has_kinase: false } });
    if (filters.psp_only)
      chips.push({ key: 'psp_only', label: 'Known PSP', clear: { psp_only: false } });
    return chips;
  }, [filters]);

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
        {/* Left Filter Sidebar (collapsible on iPad / tablet & mobile) */}
        <aside className={`panel filter-sidebar ${filtersOpen ? 'filter-sidebar--open' : ''}`}>
          <div className="flex-between mb-3">
            <strong style={{ fontSize: '0.92rem' }}>
              Filter Sites{activeFilterChips.length > 0 ? ` (${activeFilterChips.length})` : ''}
            </strong>
            <div className="flex-row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => applyFilters(INITIAL_FILTERS)}
              >
                <RotateCcw size={12} /> Reset
              </button>
              <button
                type="button"
                className="btn btn-sm explore-filter-close-btn"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close filters"
              >
                Done
              </button>
            </div>
          </div>

          <div className="filter-groups-grid">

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
            <label
              className="filter-checkbox"
              title="High-Confidence cellular function predictions at False Positive Rate (FPR) < 5%"
            >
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
            <label
              className="filter-checkbox"
              title="Pathogenic / Likely Pathogenic missense variants within ±7 aa (UniProt humsavar)"
            >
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
                checked={filters.has_kinase}
                onChange={(e) => updateFilter({ has_kinase: e.target.checked })}
              />
              Has Curated Kinase
            </label>
            <label
              className="filter-checkbox"
              title="PhosphoSitePlus (PSP) curated regulatory phosphosite"
            >
              <input
                type="checkbox"
                checked={filters.psp_only}
                onChange={(e) => updateFilter({ psp_only: e.target.checked })}
              />
              Known PSP Regulatory
            </label>
          </div>
          </div>
        </aside>

        {/* Right Results Table */}
        <section className="panel explore-results">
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
            <div className="flex-row flex-wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm explore-filter-toggle-btn ${
                  filtersOpen || activeFilterChips.length > 0 ? 'btn-active' : ''
                }`}
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
              >
                <SlidersHorizontal size={13} />
                {filtersOpen ? 'Hide Filters' : 'Filters'}
                {activeFilterChips.length > 0 && (
                  <span className="mono" style={{ fontWeight: 700 }}>
                    ({activeFilterChips.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleExportCsv}
                disabled={exporting || loading || result.total === 0}
              >
                <Download size={13} /> {exporting ? 'Exporting…' : 'Export CSV'}
              </button>
            </div>
          </div>

          {activeFilterChips.length > 0 && (
            <div className="explore-active-chips">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="explore-active-chip"
                  onClick={() => updateFilter(chip.clear)}
                  title={`Remove filter: ${chip.label}`}
                >
                  <span>{chip.label}</span>
                  <X size={11} />
                </button>
              ))}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => applyFilters(INITIAL_FILTERS)}
                style={{ fontSize: '0.73rem', padding: '2px 7px' }}
              >
                Clear all
              </button>
            </div>
          )}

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
                  <th title="High-Confidence (FPR < 5%) predicted cellular functions (van Gerwen et al. 2026)">
                    Cellular Functions
                  </th>
                  <th className="sortable" onClick={() => toggleSort('ppi_reg_count')}>
                    PPIs <ArrowUpDown size={11} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort('kinase_count')}>
                    Kinases <ArrowUpDown size={11} />
                  </th>
                  <th
                    className="sortable"
                    onClick={() => toggleSort('nearby_pathogenic_variants')}
                    title="Pathogenic / Likely Pathogenic variants within ±7 aa (UniProt humsavar)"
                  >
                    Variants <ArrowUpDown size={11} />
                  </th>
                  <th>Annotations</th>
                </tr>
              </thead>
              <tbody>
                {!loading && result.items.length === 0 && (
                  <tr>
                    <td colSpan={11}>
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
                  const protBase = `/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`;
                  return (
                    <tr key={s.site_id || `${s.uniprot}_${s.position}`}>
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
                              <button
                                key={slug}
                                type="button"
                                onClick={() => updateFilter({ process: slug, hc_only: true })}
                                className="tag tag-teal tag-link"
                                style={{ border: 'none', cursor: 'pointer' }}
                                title={`Filter by ${PROCESS_MAP[slug]?.label || slug} — High-Confidence (FPR < 5%)`}
                              >
                                {PROCESS_MAP[slug]?.short || slug}
                              </button>
                            ))}
                            {hcList.length > 2 && (
                              <span
                                className="text-xs text-subtle"
                                title="Additional High-Confidence (FPR < 5%) cellular functions"
                              >
                                +{hcList.length - 2}
                              </span>
                            )}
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
                            title="View regulated PPIs"
                          >
                            {s.ppi_reg_count}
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
                      <td className="mono">
                        {s.nearby_pathogenic_variants > 0 ? (
                          <Link
                            to={`${protBase}&tab=variants`}
                            className="tag tag-red tag-link"
                            title="Pathogenic / Likely Pathogenic variants within ±7 aa (UniProt humsavar)"
                          >
                            {s.nearby_pathogenic_variants}
                          </Link>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td>
                        <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                          {Boolean(s.is_known_psp) && (
                            <span
                              className="tag tag-teal"
                              title="PhosphoSitePlus (PSP) curated regulatory phosphosite"
                            >
                              PSP
                            </span>
                          )}
                          {Boolean(s.is_hotspot) && (
                            <span
                              className="tag tag-amber"
                              title="3D phosphorylation structural hotspot"
                            >
                              Hotspot
                            </span>
                          )}
                          {!s.is_known_psp && !s.is_hotspot && (
                            <span className="text-subtle">—</span>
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
