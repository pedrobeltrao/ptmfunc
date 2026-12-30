import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api, scoreColor, formatScore } from '../api';

export default function SearchBox({
  variant = 'hero',
  placeholder = 'Search gene, UniProt ID, or site (e.g. TP53, P04637, TP53 S15)',
  initialValue = '',
}) {
  const [query, setQuery] = useState(initialValue);
  const [results, setResults] = useState({ proteins: [], sites: [] });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const containerRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 1) {
      setResults({ proteins: [], sites: [] });
      setOpen(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await api.search(trimmed, { limit: 12 });
        if (!cancelled) {
          setResults({
            proteins: data.proteins || [],
            sites: data.sites || [],
          });
          setOpen(true);
          setActiveIdx(-1);
        }
      } catch {
        if (!cancelled) {
          setResults({ proteins: [], sites: [] });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 170);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const flatItems = [
    ...results.sites.map((s) => ({ type: 'site', data: s })),
    ...results.proteins.map((p) => ({ type: 'protein', data: p })),
  ];

  const handleSelect = (item) => {
    setOpen(false);
    if (item.type === 'site') {
      const s = item.data;
      navigate(`/protein/${encodeURIComponent(s.uniprot)}?site=${s.position}`);
    } else {
      const p = item.data;
      if ((p.site_count ?? 0) === 0 && (p.known_substrate_count ?? 0) > 0) {
        navigate(`/protein/${encodeURIComponent(p.uniprot)}?tab=kinases&mode=downstream`);
      } else {
        navigate(`/protein/${encodeURIComponent(p.uniprot)}`);
      }
    }
    if (variant === 'compact') {
      setQuery('');
    }
  };

  const handleKeyDown = (e) => {
    if (!open || flatItems.length === 0) {
      if (e.key === 'Enter' && query.trim()) {
        // Fallback: navigate to explore with query
        navigate(`/explore?q=${encodeURIComponent(query.trim())}`);
        setOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = activeIdx >= 0 ? flatItems[activeIdx] : flatItems[0];
      if (target) handleSelect(target);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`search-box ${variant === 'compact' ? 'search-box--compact' : 'search-box--hero'}`}
    >
      <div className="search-input-wrap">
        <span className="search-icon">
          <Search size={variant === 'compact' ? 15 : 18} />
        </span>
        <input
          type="text"
          className="search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (flatItems.length > 0) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Search proteins or phosphosites"
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
            aria-label="Clear search"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {open && (
        <div className="search-dropdown" role="listbox">
          {loading && flatItems.length === 0 && (
            <div className="state-box" style={{ padding: '16px' }}>
              Searching...
            </div>
          )}

          {!loading && flatItems.length === 0 && (
            <div className="state-box" style={{ padding: '18px' }}>
              No matching proteins or phosphosites for <span className="mono">"{query}"</span>
            </div>
          )}

          {results.sites.length > 0 && (
            <>
              <div className="search-group-label">Direct Phosphosite Matches</div>
              {results.sites.map((s, idx) => {
                const isActive = activeIdx === idx;
                return (
                  <div
                    key={s.site_id || `${s.uniprot}_${s.position}`}
                    className={`search-item ${isActive ? 'active' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect({ type: 'site', data: s });
                    }}
                    onMouseEnter={() => setActiveIdx(idx)}
                    role="option"
                    aria-selected={isActive}
                  >
                    <div className="search-item-main">
                      <div className="search-item-top">
                        <span className="search-item-gene">
                          {s.gene_name || s.uniprot}{' '}
                          <span className="mono">
                            {s.residue}
                            {s.position}
                          </span>
                        </span>
                        <span className="search-item-uniprot">{s.uniprot}</span>
                      </div>
                      {s.protein_name && <div className="search-item-name">{s.protein_name}</div>}
                    </div>
                    <div className="search-item-meta">
                      {s.functional_score !== null && s.functional_score !== undefined && (
                        <span
                          className="mono"
                          style={{
                            fontWeight: 600,
                            color: scoreColor(s.functional_score),
                          }}
                        >
                          score {formatScore(s.functional_score, 3)}
                        </span>
                      )}
                      <span className="tag tag-teal">Site</span>
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {results.proteins.length > 0 && (
            <>
              <div className="search-group-label">Proteins (Homo sapiens)</div>
              {results.proteins.map((p, pIdx) => {
                const flatIndex = results.sites.length + pIdx;
                const isActive = activeIdx === flatIndex;
                return (
                  <div
                    key={p.uniprot}
                    className={`search-item ${isActive ? 'active' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect({ type: 'protein', data: p });
                    }}
                    onMouseEnter={() => setActiveIdx(flatIndex)}
                    role="option"
                    aria-selected={isActive}
                  >
                    <div className="search-item-main">
                      <div className="search-item-top">
                        <span className="search-item-gene">{p.gene_name || p.uniprot}</span>
                        <span className="search-item-uniprot">{p.uniprot}</span>
                      </div>
                      <div className="search-item-name">{p.protein_name || p.entry_name}</div>
                    </div>
                    <div className="search-item-meta">
                      {p.known_substrate_count > 0 && (
                        <span className="tag tag-amber">
                          Kinase · {p.known_substrate_count}{' '}
                          {p.known_substrate_count === 1 ? 'substrate' : 'substrates'}
                        </span>
                      )}
                      <span className="mono">{p.site_count ?? 0} sites</span>
                      {p.max_functional_score !== null && p.max_functional_score !== undefined && (
                        <span
                          className="mono"
                          style={{
                            fontWeight: 600,
                            color: scoreColor(p.max_functional_score),
                          }}
                        >
                          max {formatScore(p.max_functional_score, 2)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
