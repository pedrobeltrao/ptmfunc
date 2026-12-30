import React, { useEffect, useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ExternalLink,
  AlertTriangle,
  Info,
  CheckCircle2,
  ArrowUpDown,
  ChevronDown,
  Sparkles,
} from 'lucide-react';
import {
  api,
  AFK_TRUST_TIERS,
  getAfkTierMeta,
  kinaseGroupColor,
  formatNumber,
  formatScore,
} from '../api';
import { ScoreBar } from './ScoreBadge';
import SiteContextBanner from './SiteContextBanner';

function parsePmids(raw) {
  return String(raw || '')
    .split(/[;,|\s]+/)
    .filter((x) => /^\d+$/.test(x))
    .slice(0, 3);
}

function parseSources(raw) {
  return String(raw || '')
    .split(/[;,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractKinaseFromSignature(sigName) {
  const s = String(sigName || '').trim();
  if (!s.toUpperCase().startsWith('KINASE-')) return null;
  // Formats like KINASE-PSP_CDK1, KINASE-iKiP_MAPK1, KINASE-CDK2
  const rest = s.slice(7);
  const parts = rest.split('_');
  const candidate = parts.length > 1 ? parts[parts.length - 1] : rest;
  const clean = candidate.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  return clean || null;
}

function effectTag(effect) {
  const e = String(effect || '').trim().toLowerCase();
  if (!e) return null;
  if (e.includes('up-reg') || e.includes('upreg') || e.includes('activat')) {
    return <span className="tag tag-teal">{effect}</span>;
  }
  if (e.includes('down-reg') || e.includes('downreg') || e.includes('inhibit')) {
    return <span className="tag tag-red">{effect}</span>;
  }
  return <span className="tag tag-muted">{effect}</span>;
}

function licenseTag(tier) {
  const t = String(tier || '').trim().toLowerCase();
  if (t === 'permissive') {
    return (
      <span className="tag tag-teal" title="CC-BY 4.0 / CC0 / BSD / NAR Open Access">
        Permissive
      </span>
    );
  }
  if (t === 'academic') {
    return (
      <span className="tag tag-amber" title="Academic clean reuse (CC-BY-NC / HPRD / ELM / PhosphoNetworks)">
        Academic
      </span>
    );
  }
  return <span className="tag tag-muted">{tier || 'Curated'}</span>;
}

/* -------------------------------------------------------------------------- */
/* Interactive SVG Horizontal Bar Chart of Top 15 AlphaFold Kinome Kinases    */
/* -------------------------------------------------------------------------- */

function AfkTopKinasesChart({
  kinases = [],
  curatedMatchSet,
  ptmSigKinaseSet,
  onNavigateProtein,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const top15 = useMemo(() => {
    return [...kinases]
      .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
      .slice(0, 15);
  }, [kinases]);

  const uniqueGroups = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const k of top15) {
      const g = k.kinase_group || 'Other';
      if (!seen.has(g)) {
        seen.add(g);
        list.push(g);
      }
    }
    return list;
  }, [top15]);

  if (top15.length === 0) {
    return (
      <div className="state-box">No kinase probability scores returned for this residue.</div>
    );
  }

  const maxScore = Math.max(0.5, ...top15.map((k) => Number(k.score || 0)));
  const axisMax = maxScore <= 0.65 ? 0.75 : 1.0;
  const ticks = axisMax === 0.75 ? [0, 0.25, 0.5, 0.75] : [0, 0.25, 0.5, 0.75, 1.0];

  const rowH = 32;
  const padTop = 26;
  const padBottom = 18;
  const labelLeft = 248;
  const barW = 330;
  const rightArea = 252;
  const svgW = labelLeft + barW + rightArea;
  const svgH = padTop + top15.length * rowH + padBottom;

  const hovered = hoverIdx !== null ? top15[hoverIdx] : null;

  return (
    <div className="afk-chart-wrap">
      <div style={{ overflowX: 'auto', position: 'relative' }}>
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          width="100%"
          style={{ minWidth: 680, maxWidth: 940, display: 'block' }}
          role="img"
          aria-label="Top 15 AlphaFold Kinome predicted upstream kinases"
        >
          {/* Axis header + vertical gridlines */}
          <text
            x={10}
            y={15}
            fontSize="10"
            fontWeight="600"
            fill="#64748B"
            style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            RANK · KINASE (GROUP · FAMILY)
          </text>
          <text
            x={labelLeft}
            y={15}
            fontSize="10"
            fontWeight="600"
            fill="#64748B"
            style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            CALIBRATED P(k, s)
          </text>
          <text
            x={labelLeft + barW + 14}
            y={15}
            fontSize="10"
            fontWeight="600"
            fill="#64748B"
            style={{ textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            SCORE &amp; EVIDENCE
          </text>

          {ticks.map((t) => {
            const x = labelLeft + (t / axisMax) * barW;
            return (
              <g key={t}>
                <line
                  x1={x}
                  y1={padTop - 4}
                  x2={x}
                  y2={padTop + top15.length * rowH}
                  stroke="#E2E8F0"
                  strokeDasharray={t === 0 ? undefined : '2,3'}
                />
                <text
                  x={x}
                  y={padTop + top15.length * rowH + 13}
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fill="#64748B"
                >
                  {t.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Rows */}
          {top15.map((k, idx) => {
            const y = padTop + idx * rowH;
            const score = Number(k.score || 0);
            const w = Math.max(2, Math.min(barW, (score / axisMax) * barW));
            const group = k.kinase_group || 'Other';
            const family = k.kinase_family || '';
            const color = kinaseGroupColor(group);
            const accUp = String(k.kinase_accession || '').toUpperCase();
            const nameUp = String(k.kinase_name || '').toUpperCase();
            const isCuratedMatch =
              curatedMatchSet.has(accUp) || (nameUp && curatedMatchSet.has(nameUp));
            const isPtmSigMatch = Boolean(nameUp && ptmSigKinaseSet?.has(nameUp));
            const isHovered = hoverIdx === idx;
            const groupFamilyText = family ? `${group} · ${family}` : group;
            const shortGroupFamily =
              groupFamilyText.length > 18
                ? `${groupFamilyText.slice(0, 17)}…`
                : groupFamilyText;

            return (
              <g
                key={`${k.kinase_accession}-${idx}`}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  if (k.kinase_accession) {
                    onNavigateProtein(k.kinase_accession);
                  }
                }}
              >
                <rect
                  x={0}
                  y={y}
                  width={svgW}
                  height={rowH}
                  rx={3}
                  fill={isHovered ? '#F0FDFA' : idx % 2 === 1 ? '#F8FAFC' : 'transparent'}
                />

                <text
                  x={10}
                  y={y + 20}
                  fontSize="11"
                  fontFamily="var(--font-mono)"
                  fontWeight="600"
                  fill={idx < 3 ? '#0F172A' : '#64748B'}
                >
                  #{idx + 1}
                </text>

                <text
                  x={38}
                  y={y + 20}
                  fontSize="12"
                  fontWeight="600"
                  fill="#0F766E"
                  style={{ textDecoration: isHovered ? 'underline' : 'none' }}
                >
                  {k.kinase_name || k.kinase_accession}
                </text>

                <text x={124} y={y + 20} fontSize="10.5" fill="#64748B">
                  {shortGroupFamily}
                </text>

                <rect
                  x={labelLeft}
                  y={y + 9}
                  width={barW}
                  height={14}
                  rx={3}
                  fill="#EEF2F6"
                />

                <rect
                  x={labelLeft}
                  y={y + 9}
                  width={w}
                  height={14}
                  rx={3}
                  fill={color}
                  fillOpacity={isHovered ? 1 : 0.88}
                />

                <text
                  x={labelLeft + barW + 14}
                  y={y + 20}
                  fontSize="12"
                  fontFamily="var(--font-mono)"
                  fontWeight="600"
                  fill="#0F172A"
                >
                  {score.toFixed(2)}
                </text>

                {isCuratedMatch && (
                  <g transform={`translate(${labelLeft + barW + 58}, ${y + 6})`}>
                    <rect
                      x={0}
                      y={0}
                      width={102}
                      height={20}
                      rx={3}
                      fill="#ECFDF5"
                      stroke="#6EE7B7"
                      strokeWidth={1}
                    />
                    <text
                      x={51}
                      y={13.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#047857"
                    >
                      ✓ Curated
                    </text>
                  </g>
                )}

                {isPtmSigMatch && (
                  <g
                    transform={`translate(${labelLeft + barW + (isCuratedMatch ? 166 : 58)}, ${
                      y + 6
                    })`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={74}
                      height={20}
                      rx={3}
                      fill="#EFF6FF"
                      stroke="#BFDBFE"
                      strokeWidth={1}
                    />
                    <text
                      x={37}
                      y={13.5}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="600"
                      fill="#1D4ED8"
                    >
                      PTMsigDB
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="afk-chart-footer">
        <div className="flex-row flex-wrap" style={{ gap: 12 }}>
          {uniqueGroups.map((g) => (
            <span key={g} className="legend-item">
              <span
                className="legend-dot"
                style={{ background: kinaseGroupColor(g), borderRadius: 2 }}
              />
              <span>{g}</span>
            </span>
          ))}
        </div>
        <div className="text-xs text-muted" style={{ minHeight: 18 }}>
          {hovered ? (
            <>
              <strong>{hovered.kinase_name}</strong>{' '}
              <span className="mono">({hovered.kinase_accession})</span>
              {hovered.kinase_description ? ` — ${hovered.kinase_description}` : ''} · Click row to
              view its downstream substrates
            </>
          ) : (
            'Hover any bar for kinase description; click any kinase to open its downstream substrate profile.'
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main KinaseSignalingTab Component                                          */
/* -------------------------------------------------------------------------- */

export default function KinaseSignalingTab({
  uniprot,
  protein,
  sites = [],
  kinases = [],
  knownSubstrates = [],
  signatures = [],
  afkSummary = null,
  afkProtein = null,
  afkProteinLoading = false,
  mode: externalMode,
  onModeChange,
  selectedSite = null,
  onSelectSite,
}) {
  const navigate = useNavigate();

  const isKinase = Boolean(afkSummary?.is_kinase || knownSubstrates.length > 0);
  const [internalMode, setInternalMode] = useState(() =>
    sites.length === 0 && isKinase ? 'downstream' : 'upstream'
  );

  const mode = externalMode || internalMode;
  const setMode = (nextMode) => {
    setInternalMode(nextMode);
    if (onModeChange) onModeChange(nextMode);
  };

  // Warm gene symbol resolver for AFK Predicted Substrates if available in api.js
  const [geneMapReady, setGeneMapReady] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const loader = api.preloadSearchIndex || api.resolveGenesMap;
    if (typeof loader === 'function') {
      loader()
        .then(() => {
          if (!cancelled) setGeneMapReady((v) => v + 1);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [uniprot]);

  // Curated upstream filters (default to selected site only)
  const [curatedLicenseFilter, setCuratedLicenseFilter] = useState('all'); // all | permissive
  const [curatedSelectedSiteOnly, setCuratedSelectedSiteOnly] = useState(true);
  const [showAllAfkPills, setShowAllAfkPills] = useState(false);

  // --- Downstream State (Known Curated Substrates) ---
  const [subSearch, setSubSearch] = useState('');
  const [subLicenseFilter, setSubLicenseFilter] = useState('all'); // all | permissive
  const [subSort, setSubSort] = useState({ key: 'functional_score', dir: 'desc' });
  const [subVisibleCount, setSubVisibleCount] = useState(50);

  // --- Downstream State (AlphaFold Kinome Predicted Substrates) ---
  const [afkSubConf, setAfkSubConf] = useState('');
  const [afkSubItems, setAfkSubItems] = useState([]);
  const [afkSubTotal, setAfkSubTotal] = useState(0);
  const [afkSubOffset, setAfkSubOffset] = useState(0);
  const [afkSubLoading, setAfkSubLoading] = useState(false);
  const [afkSubError, setAfkSubError] = useState(null);
  const [afkSubLoadedOnce, setAfkSubLoadedOnce] = useState(false);

  // Reset downstream AFK substrates when protein or confidence threshold changes
  useEffect(() => {
    setAfkSubItems([]);
    setAfkSubTotal(0);
    setAfkSubOffset(0);
    setAfkSubError(null);
    setAfkSubLoadedOnce(false);
    setSubVisibleCount(50);
  }, [uniprot, afkSubConf]);

  // Fetch downstream AFK predicted substrates lazily when in downstream mode
  useEffect(() => {
    if (mode !== 'downstream') return;
    if (!afkSummary?.is_kinase) return;
    if (afkSubLoadedOnce) return;

    let cancelled = false;
    setAfkSubLoading(true);
    setAfkSubError(null);

    api
      .getAlphaFoldKinomeSubstrates(uniprot, {
        limit: 30,
        offset: 0,
        confidenceThreshold: afkSubConf,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.error) {
          setAfkSubError(res.error);
        } else {
          setAfkSubItems(res.results || []);
          setAfkSubTotal(res.total || 0);
          setAfkSubOffset((res.results || []).length);
        }
        setAfkSubLoadedOnce(true);
      })
      .finally(() => {
        if (!cancelled) setAfkSubLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, uniprot, afkSummary?.is_kinase, afkSubConf, afkSubLoadedOnce]);

  const handleLoadMoreAfkSubstrates = async () => {
    setAfkSubLoading(true);
    setAfkSubError(null);
    try {
      const res = await api.getAlphaFoldKinomeSubstrates(uniprot, {
        limit: 30,
        offset: afkSubOffset,
        confidenceThreshold: afkSubConf,
      });
      if (res.error) {
        setAfkSubError(res.error);
      } else {
        const next = res.results || [];
        setAfkSubItems((prev) => [...prev, ...next]);
        setAfkSubTotal(res.total || afkSubTotal);
        setAfkSubOffset((prev) => prev + next.length);
      }
    } finally {
      setAfkSubLoading(false);
    }
  };

  // Site lookup by position for clicking site cells
  const siteByPos = useMemo(() => {
    const m = new Map();
    for (const s of sites || []) {
      m.set(Number(s.position), s);
    }
    return m;
  }, [sites]);

  // --- Derived Upstream Data (strictly bound to selectedSite — zero silent fallbacks!) ---
  const afkResults = afkProtein?.results || [];

  const afkByPosition = useMemo(() => {
    const map = new Map();
    for (const r of afkResults) {
      map.set(Number(r.unp_residue_number), r);
    }
    return map;
  }, [afkResults]);

  const afkTierCounts = useMemo(() => {
    const counts = { 'very high': 0, high: 0, medium: 0, low: 0, 'very low': 0 };
    for (const r of afkResults) {
      const k = String(r.confidence_classification || '').toLowerCase();
      if (k in counts) counts[k] += 1;
    }
    return counts;
  }, [afkResults]);

  const sortedAfkSites = useMemo(() => {
    return [...afkResults].sort(
      (a, b) =>
        Number(b.site_prediction_confidence || 0) - Number(a.site_prediction_confidence || 0)
    );
  }, [afkResults]);

  const isSelectedTyrosine = selectedSite?.residue === 'Y';

  // Exact-site AFK prediction ONLY (no silent fallback to another residue!)
  const activeAfkSite = useMemo(() => {
    if (!selectedSite || isSelectedTyrosine) return null;
    return afkByPosition.get(Number(selectedSite.position)) || null;
  }, [selectedSite, isSelectedTyrosine, afkByPosition]);

  // Curated kinases matching the currently displayed AFK site
  const curatedMatchSet = useMemo(() => {
    const set = new Set();
    if (!activeAfkSite) return set;
    const pos = Number(activeAfkSite.unp_residue_number);
    for (const k of kinases || []) {
      if (Number(k.position) === pos) {
        if (k.enzyme_uniprot) set.add(String(k.enzyme_uniprot).toUpperCase());
        if (k.enzyme_gene) set.add(String(k.enzyme_gene).toUpperCase());
      }
    }
    return set;
  }, [kinases, activeAfkSite]);

  // Exact overlap between curated kinases for this site and AFK Top 15 (plus actual AFK ranks)
  const curatedAfkOverlap = useMemo(() => {
    if (!activeAfkSite) return { top15Matches: [], outsideTop15: [], allCuratedNames: [] };
    const pos = Number(activeAfkSite.unp_residue_number);
    const siteCurated = (kinases || []).filter((k) => Number(k.position) === pos);
    if (siteCurated.length === 0) {
      return { top15Matches: [], outsideTop15: [], allCuratedNames: [] };
    }

    const sortedAll = [...(activeAfkSite.kinases || [])].sort(
      (a, b) => Number(b.score || 0) - Number(a.score || 0)
    );
    const rankByKey = new Map();
    sortedAll.forEach((k, idx) => {
      const rank = idx + 1;
      if (k.kinase_accession) rankByKey.set(String(k.kinase_accession).toUpperCase(), rank);
      if (k.kinase_name) rankByKey.set(String(k.kinase_name).toUpperCase(), rank);
    });

    const seen = new Set();
    const top15Matches = [];
    const outsideTop15 = [];
    const allCuratedNames = [];

    for (const k of siteCurated) {
      const name = k.enzyme_gene || k.enzyme_uniprot;
      const dedupKey = String(name || '').toUpperCase();
      if (!dedupKey || seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      allCuratedNames.push(name);

      const rank =
        (k.enzyme_uniprot && rankByKey.get(String(k.enzyme_uniprot).toUpperCase())) ||
        (k.enzyme_gene && rankByKey.get(String(k.enzyme_gene).toUpperCase())) ||
        null;

      if (rank !== null && rank <= 15) {
        top15Matches.push({ name, rank });
      } else {
        outsideTop15.push({ name, rank });
      }
    }

    top15Matches.sort((a, b) => a.rank - b.rank);
    outsideTop15.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    return { top15Matches, outsideTop15, allCuratedNames };
  }, [kinases, activeAfkSite]);

  // PTMsigDB KINASE-* signatures for the currently selected site (for cross-highlighting)
  const ptmSigKinaseSet = useMemo(() => {
    const set = new Set();
    if (!selectedSite) return set;
    for (const sig of signatures || []) {
      if (
        sig.site_id === selectedSite.site_id ||
        Number(sig.position) === Number(selectedSite.position)
      ) {
        const kin = extractKinaseFromSignature(sig.signature_name);
        if (kin) set.add(kin);
      }
    }
    return set;
  }, [signatures, selectedSite]);

  // Filtered curated upstream kinases table
  const visibleCuratedKinases = useMemo(() => {
    let list = kinases || [];
    if (curatedLicenseFilter === 'permissive') {
      list = list.filter((k) => String(k.license_tier || '').toLowerCase() === 'permissive');
    }
    if (curatedSelectedSiteOnly && selectedSite) {
      list = list.filter(
        (k) =>
          k.site_id === selectedSite.site_id ||
          Number(k.position) === Number(selectedSite.position)
      );
    }
    return list;
  }, [kinases, curatedLicenseFilter, curatedSelectedSiteOnly, selectedSite]);

  const permissiveUpstreamCount = useMemo(
    () =>
      (kinases || []).filter((k) => String(k.license_tier || '').toLowerCase() === 'permissive')
        .length,
    [kinases]
  );

  // --- Derived Downstream Data ---
  const knownSubstrateLookup = useMemo(() => {
    const set = new Set();
    for (const s of knownSubstrates || []) {
      const u = String(s.substrate_uniprot || '').toUpperCase();
      const pos = Number(s.position);
      if (u && Number.isFinite(pos)) set.add(`${u}:${pos}`);
    }
    return set;
  }, [knownSubstrates]);

  const permissiveSubCount = useMemo(
    () =>
      (knownSubstrates || []).filter(
        (s) => String(s.license_tier || '').toLowerCase() === 'permissive'
      ).length,
    [knownSubstrates]
  );

  const filteredSortedKnownSubstrates = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    let list = knownSubstrates || [];
    if (subLicenseFilter === 'permissive') {
      list = list.filter((s) => String(s.license_tier || '').toLowerCase() === 'permissive');
    }
    if (q) {
      list = list.filter((s) => {
        const siteLbl = `${s.residue || ''}${s.position || ''}`.toLowerCase();
        return (
          String(s.substrate_gene || '').toLowerCase().includes(q) ||
          String(s.substrate_uniprot || '').toLowerCase().includes(q) ||
          siteLbl.includes(q) ||
          String(s.sources || '').toLowerCase().includes(q)
        );
      });
    }
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (subSort.key === 'substrate_gene') {
        const cmp = String(a.substrate_gene || a.substrate_uniprot || '').localeCompare(
          String(b.substrate_gene || b.substrate_uniprot || '')
        );
        return subSort.dir === 'asc' ? cmp : -cmp;
      }
      const av = a[subSort.key] ?? -Infinity;
      const bv = b[subSort.key] ?? -Infinity;
      return subSort.dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    return sorted;
  }, [knownSubstrates, subSearch, subLicenseFilter, subSort]);

  const toggleSubSort = (key) => {
    setSubSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'substrate_gene' || key === 'position' ? 'asc' : 'desc' }
    );
  };

  // Flatten AlphaFold Kinome predicted substrates (keep top 3 highest-scoring sites per substrate protein)
  const flattenedAfkSubstrates = useMemo(() => {
    const rows = [];
    for (const item of afkSubItems) {
      const subSites = [...(item.sites || [])]
        .sort((a, b) => Number(b.kinase_score || 0) - Number(a.kinase_score || 0))
        .slice(0, 3);
      for (const st of subSites) {
        const acc = String(item.substrate_accession || '').toUpperCase();
        const key = `${acc}:${Number(st.residue_number)}`;
        const resolvedGene = api.getGeneSymbol?.(acc) || null;
        rows.push({
          substrate_accession: item.substrate_accession,
          substrate_gene: resolvedGene,
          substrate_description: item.substrate_description,
          residue_number: st.residue_number,
          residue: st.residue,
          kinase_score: st.kinase_score,
          site_prediction_confidence: st.site_prediction_confidence,
          confidence_classification: st.confidence_classification,
          is_curated_match: knownSubstrateLookup.has(key),
        });
      }
    }
    rows.sort((a, b) => Number(b.kinase_score || 0) - Number(a.kinase_score || 0));
    return rows;
  }, [afkSubItems, knownSubstrateLookup, geneMapReady]);

  const handleSelectAfkPill = (pos) => {
    const match = siteByPos.get(Number(pos));
    if (match && onSelectSite) {
      onSelectSite(match);
    }
  };

  const activeTopKinase = useMemo(() => {
    if (!activeAfkSite?.kinases?.length) return null;
    return [...activeAfkSite.kinases].sort(
      (a, b) => Number(b.score || 0) - Number(a.score || 0)
    )[0];
  }, [activeAfkSite]);

  const activeTierMeta = activeAfkSite
    ? getAfkTierMeta(activeAfkSite.confidence_classification)
    : null;
  const activeConfNorm = String(activeAfkSite?.confidence_classification || '').toLowerCase();
  const topScoreNum = Number(activeTopKinase?.score || 0);
  const showStandoutCallout =
    activeAfkSite &&
    (activeConfNorm === 'low' || activeConfNorm === 'very low') &&
    topScoreNum >= 0.25;
  const showAbstentionCaution =
    activeAfkSite && activeConfNorm === 'very low' && topScoreNum < 0.25;

  const geneLabel = protein?.gene_name || uniprot;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Kinase / Substrate Mode Switcher (only shown when protein is a kinase) */}
      {isKinase && (
        <div className="panel" style={{ padding: '12px 18px' }}>
          <div className="flex-between flex-wrap" style={{ gap: 12 }}>
            <div className="flex-row flex-wrap" style={{ gap: 10 }}>
              <span
                className="text-xs text-muted"
                style={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
              >
                Signaling Perspective
              </span>
              <div className="segmented-control" role="tablist" aria-label="Kinase signaling view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'upstream'}
                  className={`segmented-btn ${mode === 'upstream' ? 'active' : ''}`}
                  onClick={() => setMode('upstream')}
                >
                  Upstream Kinases (as Substrate)
                  <span className="segmented-count">{kinases.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'downstream'}
                  className={`segmented-btn ${mode === 'downstream' ? 'active' : ''}`}
                  onClick={() => setMode('downstream')}
                >
                  Downstream Substrates (as Kinase)
                  <span className="segmented-count">{knownSubstrates.length}</span>
                </button>
              </div>
            </div>
            {afkSummary?.is_kinase && (
              <div className="text-xs text-muted">
                AlphaFold Kinome Enzyme:{' '}
                <strong style={{ color: 'var(--ink-primary)' }}>{afkSummary.kinase_name}</strong>
                {afkSummary.kinase_group && (
                  <>
                    {' · '}
                    <span className="mono">
                      {afkSummary.kinase_group}
                      {afkSummary.kinase_family ? ` / ${afkSummary.kinase_family}` : ''}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* UPSTREAM KINASES VIEW (SUBSTRATE MODE)                              */}
      {/* =================================================================== */}
      {mode === 'upstream' && (
        <>
          {/* Section A: AlphaFold Kinome 3D Predictions */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  <Sparkles size={15} style={{ color: 'var(--accent-primary)' }} />
                  AlphaFold Kinome — 3D Upstream Kinase Predictions
                  {afkResults.length > 0 && (
                    <span className="tag tag-teal">{afkResults.length} S/T sites</span>
                  )}
                </div>
                <div className="panel-subtitle">
                  Live structure-based catalytic compatibility across 372 active human Ser/Thr
                  kinases (Google DeepMind &amp; EMBL-EBI, Dec 2026)
                </div>
              </div>
              <a
                href={`https://alphafold.ebi.ac.uk/entry/${encodeURIComponent(uniprot)}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
              >
                Open in AlphaFold DB <ExternalLink size={12} />
              </a>
            </div>

            {afkProteinLoading ? (
              <div className="state-box">
                <span className="spinner" />
                <div className="mt-2">
                  Querying AlphaFold Kinome API for {geneLabel} ({uniprot})…
                </div>
              </div>
            ) : afkProtein?.error ? (
              <div className="panel-body">
                <div className="error-banner">{afkProtein.error}</div>
              </div>
            ) : afkResults.length === 0 ? (
              <div className="state-box">
                No AlphaFold Kinome Ser/Thr predictions are available for {geneLabel} ({uniprot}).
                Curated experimental kinase–substrate annotations (covering S/T/Y) are shown below.
              </div>
            ) : (
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* 1. Selected Site ETD@10 Banner / pY or Missing-Site Context Banner (immediately visible at top!) */}
                {isSelectedTyrosine ? (
                  <SiteContextBanner
                    message={
                      <>
                        Selected site{' '}
                        <strong className="mono">
                          {geneLabel} {selectedSite.residue}
                          {selectedSite.position}
                        </strong>{' '}
                        is a Phosphotyrosine (pY) — AlphaFold Kinome covers{' '}
                        <strong>Serine/Threonine (S/T)</strong> sites only. Curated experimental
                        kinases below cover all S/T/Y residues.
                      </>
                    }
                    jumpSites={sortedAfkSites
                      .filter((r) => siteByPos.has(Number(r.unp_residue_number)))
                      .slice(0, 4)
                      .map((r) => {
                        const pos = Number(r.unp_residue_number);
                        return {
                          site: siteByPos.get(pos),
                          label: `${r.unp_residue_name}${pos}`,
                          detail: `ETD ${Number(r.site_prediction_confidence || 0).toFixed(2)}`,
                        };
                      })}
                    onSelectSite={onSelectSite}
                  />
                ) : !activeAfkSite ? (
                  <SiteContextBanner
                    tone="caution"
                    message={
                      <>
                        No AlphaFold Kinome prediction is available for{' '}
                        <strong className="mono">
                          {selectedSite
                            ? `${geneLabel} ${selectedSite.residue}${selectedSite.position}`
                            : 'the selected site'}
                        </strong>{' '}
                        — showing <strong>{afkResults.length}</strong> predicted S/T site
                        {afkResults.length === 1 ? '' : 's'} on {geneLabel} below.
                      </>
                    }
                    jumpSites={sortedAfkSites
                      .filter((r) => siteByPos.has(Number(r.unp_residue_number)))
                      .slice(0, 4)
                      .map((r) => {
                        const pos = Number(r.unp_residue_number);
                        return {
                          site: siteByPos.get(pos),
                          label: `${r.unp_residue_name}${pos}`,
                          detail: `ETD ${Number(r.site_prediction_confidence || 0).toFixed(2)}`,
                        };
                      })}
                    onSelectSite={onSelectSite}
                  />
                ) : (
                  <>
                    {/* ETD@10 Trust Tier Banner */}
                    <div
                      className="afk-etd-banner"
                      style={{
                        background: activeTierMeta.bg,
                        borderColor: activeTierMeta.border,
                      }}
                    >
                      <div className="flex-between flex-wrap" style={{ gap: 12 }}>
                        <div className="flex-row flex-wrap" style={{ gap: 10 }}>
                          <span
                            className="mono"
                            style={{
                              fontSize: '1.05rem',
                              fontWeight: 700,
                              color: 'var(--ink-primary)',
                            }}
                          >
                            {geneLabel} {activeAfkSite.unp_residue_name}
                            {activeAfkSite.unp_residue_number}
                          </span>
                          <span
                            className="tag"
                            style={{
                              background: '#FFFFFF',
                              borderColor: activeTierMeta.border,
                              color: activeTierMeta.color,
                              fontWeight: 700,
                            }}
                          >
                            {activeTierMeta.label} Confidence
                          </span>
                          <span
                            className="mono text-sm"
                            style={{ color: 'var(--ink-secondary)' }}
                            title="Expected True Discoveries in Top 10 (AlphaFold Kinome site-level confidence)"
                          >
                            ETD@10 ={' '}
                            <strong>
                              {Number(activeAfkSite.site_prediction_confidence || 0).toFixed(2)}
                            </strong>
                          </span>
                        </div>
                        <div className="flex-row flex-wrap" style={{ gap: 6 }}>
                          {curatedAfkOverlap.top15Matches.length > 0 ? (
                            <span
                              className="tag tag-teal"
                              title="Curated experimental kinase(s) appearing within the AlphaFold Kinome Top 15 predictions"
                            >
                              <CheckCircle2 size={12} /> Top-15 curated match:{' '}
                              {curatedAfkOverlap.top15Matches
                                .slice(0, 3)
                                .map((m) => `${m.name} (#${m.rank})`)
                                .join(', ')}
                            </span>
                          ) : curatedAfkOverlap.outsideTop15.length > 0 ? (
                            <span
                              className="tag tag-muted"
                              title={`Curated kinases for ${activeAfkSite.unp_residue_name}${activeAfkSite.unp_residue_number}: ${curatedAfkOverlap.outsideTop15
                                .map((m) =>
                                  m.rank ? `${m.name} (AF-Kinome #${m.rank})` : `${m.name} (not in AF-Kinome)`
                                )
                                .join(', ')}`}
                            >
                              Curated on {activeAfkSite.unp_residue_name}
                              {activeAfkSite.unp_residue_number}:{' '}
                              {curatedAfkOverlap.outsideTop15
                                .slice(0, 3)
                                .map((m) => (m.rank ? `${m.name} (#${m.rank})` : m.name))
                                .join(', ')}
                              {curatedAfkOverlap.outsideTop15.length > 3
                                ? ` +${curatedAfkOverlap.outsideTop15.length - 3}`
                                : ''}{' '}
                              (outside Top 15)
                            </span>
                          ) : null}
                          {ptmSigKinaseSet.size > 0 && (
                            <span className="tag tag-blue">
                              PTMsigDB KINASE: {Array.from(ptmSigKinaseSet).slice(0, 3).join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-xs text-muted" style={{ marginTop: 6 }}>
                        {activeTierMeta.desc}
                      </div>
                    </div>

                    {showStandoutCallout && activeTopKinase && (
                      <div className="afk-callout afk-callout--standout">
                        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <strong>Standout single-kinase signal:</strong> Although site-level
                          ensemble ETD@10 is <em>{activeTierMeta.label}</em>,{' '}
                          <strong>{activeTopKinase.kinase_name}</strong> reaches{' '}
                          <span className="mono">
                            P(k,s) = {Number(activeTopKinase.score).toFixed(2)}
                          </span>{' '}
                          (≥ 0.25). Singleton or narrow-specificity kinases and{' '}
                          <em>cis</em>-autophosphorylation sites often show a single high-scoring
                          kinase without paralog mass in ranks #2–#10.
                        </div>
                      </div>
                    )}

                    {showAbstentionCaution && (
                      <div className="afk-callout afk-callout--caution">
                        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <strong>Abstention caution:</strong> Both site-level ETD@10 (&lt; 1.25)
                          and top kinase probability (
                          <span className="mono">P(k,s) = {topScoreNum.toFixed(2)}</span> &lt; 0.25)
                          are very low. Treat candidate rankings below as exploratory only.
                        </div>
                      </div>
                    )}

                    {/* Interactive SVG Horizontal Bar Chart of Top 15 Predicted Kinases */}
                    <AfkTopKinasesChart
                      kinases={activeAfkSite.kinases || []}
                      curatedMatchSet={curatedMatchSet}
                      ptmSigKinaseSet={ptmSigKinaseSet}
                      onNavigateProtein={(acc) =>
                        navigate(`/protein/${encodeURIComponent(acc)}?tab=kinases&mode=downstream`)
                      }
                    />
                  </>
                )}

                {/* 2. Quick Site Selector Pills (capped to 12 with Show all toggle) */}
                <div>
                  <div className="flex-between flex-wrap" style={{ gap: 8, marginBottom: 6 }}>
                    <div className="text-xs text-muted" style={{ fontWeight: 600 }}>
                      S/T sites with AlphaFold Kinome predictions (ordered by ETD@10 confidence):
                    </div>
                    {sortedAfkSites.length > 12 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setShowAllAfkPills((v) => !v)}
                      >
                        {showAllAfkPills
                          ? 'Show fewer'
                          : `Show all ${sortedAfkSites.length} sites`}
                      </button>
                    )}
                  </div>
                  <div className="afk-site-pills">
                    {(showAllAfkPills ? sortedAfkSites : sortedAfkSites.slice(0, 12)).map((r) => {
                      const pos = Number(r.unp_residue_number);
                      const matchedSite = siteByPos.get(pos);
                      const isSel = selectedSite && Number(selectedSite.position) === pos;
                      const tMeta = getAfkTierMeta(r.confidence_classification);
                      return (
                        <button
                          key={pos}
                          type="button"
                          className={`afk-site-pill ${isSel ? 'active' : ''}`}
                          onClick={() => handleSelectAfkPill(pos)}
                          disabled={!matchedSite}
                          title={
                            matchedSite
                              ? `${r.unp_residue_name}${pos} — ETD@10 ${Number(
                                  r.site_prediction_confidence || 0
                                ).toFixed(2)} (${tMeta.label})`
                              : `${r.unp_residue_name}${pos} (not in Ochoa site list)`
                          }
                        >
                          <span
                            className="afk-tier-dot"
                            style={{ background: tMeta.color, width: 7, height: 7 }}
                          />
                          <span className="mono">
                            {r.unp_residue_name}
                            {pos}
                          </span>
                          <span className="mono text-xs" style={{ opacity: 0.72 }}>
                            {Number(r.site_prediction_confidence || 0).toFixed(1)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Protein-wide 5-Tier Summary Strip */}
                <div className="afk-tier-strip">
                  {AFK_TRUST_TIERS.map((tier) => (
                    <div key={tier.key} className="afk-tier-cell" title={tier.desc}>
                      <div className="flex-between" style={{ gap: 6 }}>
                        <span className="afk-tier-dot" style={{ background: tier.color }} />
                        <span
                          className="mono"
                          style={{
                            fontWeight: 700,
                            fontSize: '1.05rem',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          {afkTierCounts[tier.key]}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: tier.color,
                          marginTop: 2,
                        }}
                      >
                        {tier.label}
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: '0.68rem', color: 'var(--ink-subtle)' }}
                      >
                        ETD@10 {tier.range}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="afk-license-note">
                  <strong>Interpretation &amp; Attribution:</strong> AlphaFold Kinome predicts{' '}
                  <em>in vitro</em> 3D catalytic compatibility for monomeric, unprimed substrates
                  and does not model cellular co-expression, subcellular localization, cell-cycle
                  timing, scaffolds/cyclins, or phospho-priming. Predictions from{' '}
                  <strong>AlphaFold Kinome</strong> (Basu et al. 2026, Google DeepMind &amp;
                  EMBL-EBI) are provided under{' '}
                  <a
                    href="https://creativecommons.org/licenses/by-nc/4.0/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC BY-NC 4.0 (Non-Commercial) <ExternalLink size={10} />
                  </a>
                  .
                </div>
              </div>
            )}
          </div>

          {/* Section B: Curated Known Kinases & Phosphatases */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  Curated Known Upstream Kinases &amp; Phosphatases ({visibleCuratedKinases.length})
                </div>
                <div className="panel-subtitle">
                  License-audited experimental literature edges from OmniPath Clean Tier 2, Live
                  SIGNOR (CC-BY 4.0), and UniProtKB modified-residue curation (CC-BY 4.0)
                </div>
              </div>

              <div className="flex-row flex-wrap" style={{ gap: 10 }}>
                <div className="segmented-control" role="group" aria-label="License tier filter">
                  <button
                    type="button"
                    className={`segmented-btn ${curatedLicenseFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setCuratedLicenseFilter('all')}
                  >
                    All Clean Curated ({kinases.length})
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${
                      curatedLicenseFilter === 'permissive' ? 'active' : ''
                    }`}
                    onClick={() => setCuratedLicenseFilter('permissive')}
                  >
                    Permissive Only ({permissiveUpstreamCount})
                  </button>
                </div>

                {selectedSite && (
                  <label className="filter-checkbox" style={{ marginBottom: 0 }}>
                    <input
                      type="checkbox"
                      checked={curatedSelectedSiteOnly}
                      onChange={(e) => setCuratedSelectedSiteOnly(e.target.checked)}
                    />
                    Site{' '}
                    <span className="mono">
                      {selectedSite.residue}
                      {selectedSite.position}
                    </span>{' '}
                    only
                  </label>
                )}
              </div>
            </div>

            {visibleCuratedKinases.length === 0 ? (
              <div className="state-box">
                No curated upstream kinases or phosphatases match the current filter
                {curatedSelectedSiteOnly && selectedSite
                  ? ` for ${selectedSite.residue}${selectedSite.position}`
                  : ''}
                .
                {curatedSelectedSiteOnly && kinases.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setCuratedSelectedSiteOnly(false)}
                    >
                      Show all {kinases.length} curated kinase links across {geneLabel}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Site</th>
                      <th>Enzyme</th>
                      <th>Modification</th>
                      <th>SIGNOR Effect</th>
                      <th>Leaf Sources</th>
                      <th>License Tier</th>
                      <th>References</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCuratedKinases.map((k, idx) => {
                      const pmids = parsePmids(k.references_pmids);
                      const srcList = parseSources(k.sources);
                      const isDephos = String(k.modification || '')
                        .toLowerCase()
                        .includes('dephos');
                      const matchedSite = siteByPos.get(Number(k.position));
                      const isSelSite =
                        selectedSite && Number(selectedSite.position) === Number(k.position);
                      const isPtmSig =
                        isSelSite &&
                        k.enzyme_gene &&
                        ptmSigKinaseSet.has(String(k.enzyme_gene).toUpperCase());

                      return (
                        <tr
                          key={k.id || `${k.enzyme_uniprot}-${k.position}-${idx}`}
                          className={isSelSite ? 'row-selected' : ''}
                        >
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
                                title={`Select ${k.residue}${k.position}`}
                              >
                                {k.residue}
                                {k.position}
                              </button>
                            ) : (
                              <span>
                                {k.residue}
                                {k.position}
                              </span>
                            )}
                          </td>
                          <td>
                            {k.enzyme_uniprot ? (
                              <Link
                                to={`/protein/${encodeURIComponent(
                                  k.enzyme_uniprot
                                )}?tab=kinases&mode=downstream`}
                                style={{ fontWeight: 600 }}
                              >
                                {k.enzyme_gene || k.enzyme_uniprot}
                              </Link>
                            ) : (
                              <strong>{k.enzyme_gene}</strong>
                            )}
                            {k.enzyme_uniprot && (
                              <span
                                className="mono text-xs text-subtle"
                                style={{ marginLeft: 6 }}
                              >
                                {k.enzyme_uniprot}
                              </span>
                            )}
                            {isPtmSig && (
                              <span className="tag tag-blue" style={{ marginLeft: 6 }}>
                                PTMsigDB
                              </span>
                            )}
                          </td>
                          <td>
                            <span className={`tag ${isDephos ? 'tag-amber' : 'tag-teal'}`}>
                              {k.modification || 'phosphorylation'}
                            </span>
                          </td>
                          <td>{effectTag(k.effect) || <span className="text-subtle">—</span>}</td>
                          <td>
                            {srcList.length > 0 ? (
                              <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                                {srcList.map((src) => (
                                  <span key={src} className="tag tag-muted">
                                    {src}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>{licenseTag(k.license_tier)}</td>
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
                              <span className="text-subtle">—</span>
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
        </>
      )}

      {/* =================================================================== */}
      {/* DOWNSTREAM SUBSTRATES VIEW (KINASE MODE)                            */}
      {/* =================================================================== */}
      {mode === 'downstream' && (
        <>
          {/* Sub-panel A: Known Curated Substrates */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  Known Curated Substrates of {geneLabel} ({filteredSortedKnownSubstrates.length})
                </div>
                <div className="panel-subtitle">
                  Reverse kinase → substrate lookup from OmniPath Clean Tier 2, Live SIGNOR, and
                  UniProtKB, ranked by Ochoa et al. (2020) Functional Score
                </div>
              </div>

              <div className="flex-row flex-wrap" style={{ gap: 10 }}>
                <input
                  type="text"
                  className="input"
                  style={{ width: 210, padding: '5px 10px', fontSize: '0.8rem' }}
                  placeholder="Filter substrate, UniProt, site..."
                  value={subSearch}
                  onChange={(e) => setSubSearch(e.target.value)}
                />
                <div className="segmented-control" role="group" aria-label="Substrate license filter">
                  <button
                    type="button"
                    className={`segmented-btn ${subLicenseFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setSubLicenseFilter('all')}
                  >
                    All Clean ({knownSubstrates.length})
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${
                      subLicenseFilter === 'permissive' ? 'active' : ''
                    }`}
                    onClick={() => setSubLicenseFilter('permissive')}
                  >
                    Permissive ({permissiveSubCount})
                  </button>
                </div>
              </div>
            </div>

            {filteredSortedKnownSubstrates.length === 0 ? (
              <div className="state-box">
                No curated substrates match the current filter for {geneLabel}.
              </div>
            ) : (
              <>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th className="sortable" onClick={() => toggleSubSort('substrate_gene')}>
                          Substrate <ArrowUpDown size={11} />
                        </th>
                        <th className="sortable" onClick={() => toggleSubSort('position')}>
                          Site <ArrowUpDown size={11} />
                        </th>
                        <th className="sortable" onClick={() => toggleSubSort('functional_score')}>
                          Functional Score <ArrowUpDown size={11} />
                        </th>
                        <th>Modification / Effect</th>
                        <th>Sources</th>
                        <th>License Tier</th>
                        <th>References</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSortedKnownSubstrates.slice(0, subVisibleCount).map((s, idx) => {
                        const pmids = parsePmids(s.references_pmids);
                        const srcList = parseSources(s.sources);
                        const isDephos = String(s.modification || '')
                          .toLowerCase()
                          .includes('dephos');
                        return (
                          <tr
                            key={
                              s.site_id ||
                              `${s.substrate_uniprot}-${s.position}-${s.modification}-${idx}`
                            }
                          >
                            <td>
                              <Link
                                to={`/protein/${encodeURIComponent(
                                  s.substrate_uniprot
                                )}?site=${encodeURIComponent(s.position)}`}
                                style={{ fontWeight: 600 }}
                              >
                                {s.substrate_gene || s.substrate_uniprot}
                              </Link>
                              <span
                                className="mono text-xs text-subtle"
                                style={{ marginLeft: 6 }}
                              >
                                {s.substrate_uniprot}
                              </span>
                            </td>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              <Link
                                to={`/protein/${encodeURIComponent(
                                  s.substrate_uniprot
                                )}?site=${encodeURIComponent(s.position)}`}
                                style={{ fontWeight: 600 }}
                              >
                                {s.residue}
                                {s.position}
                              </Link>
                            </td>
                            <td>
                              <ScoreBar score={s.functional_score} />
                            </td>
                            <td>
                              <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                                <span className={`tag ${isDephos ? 'tag-amber' : 'tag-teal'}`}>
                                  {s.modification || 'phosphorylation'}
                                </span>
                                {effectTag(s.effect)}
                              </div>
                            </td>
                            <td>
                              <div className="flex-row flex-wrap" style={{ gap: 4 }}>
                                {srcList.map((src) => (
                                  <span key={src} className="tag tag-muted">
                                    {src}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td>{licenseTag(s.license_tier)}</td>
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
                                <span className="text-subtle">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredSortedKnownSubstrates.length > subVisibleCount && (
                  <div className="pagination-bar">
                    <span>
                      Showing {subVisibleCount} of {filteredSortedKnownSubstrates.length} curated
                      substrates
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setSubVisibleCount((c) => c + 50)}
                    >
                      <ChevronDown size={13} /> Show 50 more
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Sub-panel B: AlphaFold Kinome Predicted Substrates */}
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">
                  <Sparkles size={15} style={{ color: 'var(--accent-primary)' }} />
                  AlphaFold Kinome — Predicted Substrates of {geneLabel}
                  {afkSubTotal > 0 && (
                    <span className="tag tag-teal">
                      {formatNumber(afkSubTotal)} substrate proteins
                    </span>
                  )}
                </div>
                <div className="panel-subtitle">
                  Live reverse lookup from AlphaFold Kinome API (CC BY-NC 4.0), cross-referenced
                  against curated substrates above
                </div>
              </div>

              {afkSummary?.is_kinase && (
                <div className="flex-row" style={{ gap: 8 }}>
                  <label className="text-xs text-muted" htmlFor="afk-sub-conf-select">
                    Trust Tier:
                  </label>
                  <select
                    id="afk-sub-conf-select"
                    className="select"
                    style={{ padding: '4px 9px', fontSize: '0.78rem' }}
                    value={afkSubConf}
                    onChange={(e) => setAfkSubConf(e.target.value)}
                  >
                    <option value="">All confidence tiers</option>
                    <option value="very high">Very High (ETD@10 ≥ 2.75)</option>
                    <option value="high">High (≥ 2.25)</option>
                    <option value="medium">Medium (≥ 1.75)</option>
                    <option value="low">Low (≥ 1.25)</option>
                  </select>
                </div>
              )}
            </div>

            {!afkSummary?.is_kinase ? (
              <div className="state-box">
                {geneLabel} ({uniprot}) is not in the 372 active human Ser/Thr kinase panel of
                AlphaFold Kinome (e.g., tyrosine kinase, phosphatase, or atypical enzyme). Curated
                substrates are listed above.
              </div>
            ) : afkSubLoading && afkSubItems.length === 0 ? (
              <div className="state-box">
                <span className="spinner" />
                <div className="mt-2">
                  Loading AlphaFold Kinome predicted substrates for {geneLabel}…
                </div>
              </div>
            ) : afkSubError ? (
              <div className="panel-body">
                <div className="error-banner">{afkSubError}</div>
              </div>
            ) : flattenedAfkSubstrates.length === 0 ? (
              <div className="state-box">
                No predicted substrates returned for the selected confidence threshold.
              </div>
            ) : (
              <>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Substrate</th>
                        <th>Residue</th>
                        <th>P(k, s)</th>
                        <th>ETD@10 Trust Tier</th>
                        <th>Curated Match</th>
                      </tr>
                    </thead>
                    <tbody>
                      {flattenedAfkSubstrates.map((row, idx) => {
                        const tMeta = getAfkTierMeta(row.confidence_classification);
                        const pScore = Number(row.kinase_score || 0);
                        return (
                          <tr
                            key={`${row.substrate_accession}-${row.residue_number}-${idx}`}
                          >
                            <td className="mono text-subtle" style={{ fontWeight: 600 }}>
                              #{idx + 1}
                            </td>
                            <td>
                              <Link
                                to={`/protein/${encodeURIComponent(
                                  row.substrate_accession
                                )}?site=${encodeURIComponent(row.residue_number)}`}
                                style={{ fontWeight: 600 }}
                              >
                                {row.substrate_gene || row.substrate_accession}
                              </Link>
                              {row.substrate_gene && (
                                <span
                                  className="mono text-xs text-subtle"
                                  style={{ marginLeft: 6 }}
                                >
                                  {row.substrate_accession}
                                </span>
                              )}
                              {row.substrate_description && (
                                <div
                                  className="text-xs text-muted"
                                  style={{
                                    maxWidth: 320,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                  title={row.substrate_description}
                                >
                                  {row.substrate_description}
                                </div>
                              )}
                            </td>
                            <td className="mono" style={{ fontWeight: 600 }}>
                              <Link
                                to={`/protein/${encodeURIComponent(
                                  row.substrate_accession
                                )}?site=${encodeURIComponent(row.residue_number)}`}
                              >
                                {row.residue}
                                {row.residue_number}
                              </Link>
                            </td>
                            <td>
                              <div className="score-cell">
                                <div className="score-bar-track">
                                  <div
                                    className="score-bar-fill"
                                    style={{
                                      width: `${Math.min(100, Math.round(pScore * 100))}%`,
                                      background: kinaseGroupColor(afkSummary?.kinase_group),
                                    }}
                                  />
                                </div>
                                <span className="score-num">{formatScore(pScore, 2)}</span>
                              </div>
                            </td>
                            <td>
                              <div className="flex-row" style={{ gap: 6 }}>
                                <span
                                  className="tag"
                                  style={{
                                    background: tMeta.bg,
                                    borderColor: tMeta.border,
                                    color: tMeta.color,
                                  }}
                                >
                                  {tMeta.label}
                                </span>
                                <span className="mono text-xs text-muted">
                                  {formatScore(row.site_prediction_confidence, 2)}
                                </span>
                              </div>
                            </td>
                            <td>
                              {row.is_curated_match ? (
                                <span className="tag tag-teal">
                                  <CheckCircle2 size={11} /> Curated Match
                                </span>
                              ) : (
                                <span className="text-subtle">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="pagination-bar">
                  <span>
                    Loaded {afkSubItems.length} of {formatNumber(afkSubTotal)} predicted substrate
                    proteins ({flattenedAfkSubstrates.length} top sites displayed)
                  </span>
                  {afkSubOffset < afkSubTotal && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleLoadMoreAfkSubstrates}
                      disabled={afkSubLoading}
                    >
                      {afkSubLoading ? 'Loading…' : 'Load More Substrates'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
