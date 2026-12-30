import { useEffect, useMemo, useState } from 'react';
import { api, PROCESS_MAP } from '../api';

/**
 * Decode Ochoa ACCpro / SSpro / disorder codes into plain-English labels.
 */
export function decodeStructure(site) {
  if (!site) {
    return { exposureLabel: null, ssLabel: null, disorderLabel: null };
  }

  // Exposure (ACCpro: 'e' / 'exposed' vs 'b' / 'buried')
  let exposureLabel = null;
  const rawAcc = String(site.accpro ?? '').trim().toLowerCase();
  if (rawAcc === 'e' || rawAcc === 'exposed' || rawAcc.startsWith('exp')) {
    exposureLabel = 'Exposed';
  } else if (rawAcc === 'b' || rawAcc === 'buried' || rawAcc.startsWith('bur')) {
    exposureLabel = 'Buried';
  }

  // Secondary structure (SSpro / DSSP: H/G/I -> Helix, E/B -> Sheet, C/T/S/- -> Coil)
  let ssLabel = null;
  const rawSs = String(site.sspro ?? '').trim().toUpperCase();
  if (rawSs === 'H' || rawSs === 'G' || rawSs === 'I' || rawSs.includes('HELIX')) {
    ssLabel = 'Helix';
  } else if (rawSs === 'E' || rawSs === 'B' || rawSs.includes('SHEET') || rawSs.includes('STRAND')) {
    ssLabel = 'Sheet';
  } else if (rawSs === 'C' || rawSs === 'T' || rawSs === 'S' || rawSs === '-' || rawSs.includes('COIL')) {
    ssLabel = 'Coil';
  }

  // Disorder
  let disorderLabel = null;
  if (site.is_disordered === 1 || site.is_disordered === true) {
    disorderLabel = 'IDR';
  } else if (site.is_disordered === 0 || site.is_disordered === false) {
    disorderLabel = 'Ordered';
  }

  return { exposureLabel, ssLabel, disorderLabel };
}

/**
 * Parse residue numbers from a single Ogata 2026 PPI row's `interfaces_1` string
 * (plus the phosphosite itself if marked direct interface).
 */
export function parseRowInterfaceResidues(ppiRow) {
  if (!ppiRow) return [];
  const resSet = new Set();
  if (ppiRow.is_direct_interface || ppiRow.is_interface_psite) {
    const pos = Number(ppiRow.position);
    if (Number.isFinite(pos) && pos > 0) resSet.add(pos);
  }
  const raw = ppiRow.interfaces_1 || '';
  if (typeof raw === 'string' && raw.trim()) {
    const nums = raw.match(/\d+/g);
    if (nums) {
      for (const n of nums) {
        const val = parseInt(n, 10);
        if (val > 0 && val < 50000) resSet.add(val);
      }
    }
  }
  return Array.from(resSet).sort((a, b) => a - b);
}

/**
 * Unified data hook for the Protein Workspace.
 *
 * Loads `api.getProtein(uniprot)` immediately and launches non-blocking background
 * fetches for AlphaFold Kinome (summary + protein annotations) and qPTM 3.0 protein
 * regulation, pre-indexing all 6 modalities onto every phosphosite (`enrichedSites`).
 */
export function useProteinData(uniprot) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [afkSummary, setAfkSummary] = useState(null);
  const [afkProtein, setAfkProtein] = useState(null);
  const [afkProteinLoading, setAfkProteinLoading] = useState(false);

  const [protReg, setProtReg] = useState(null);
  const [protRegLoading, setProtRegLoading] = useState(false);
  const [protRegError, setProtRegError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAfkSummary(null);
    setAfkProtein(null);
    setAfkProteinLoading(false);
    setProtReg(null);
    setProtRegLoading(false);
    setProtRegError(null);

    api
      .getProtein(uniprot)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoading(false);

        const resolvedAcc = res?.protein?.uniprot || uniprot;

        // 1) AlphaFold Kinome enzyme summary (non-blocking)
        api
          .getAlphaFoldKinomeSummary(resolvedAcc)
          .then((summaryRes) => {
            if (!cancelled) setAfkSummary(summaryRes);
          })
          .catch(() => {});

        // 2) AlphaFold Kinome upstream site predictions (non-blocking)
        setAfkProteinLoading(true);
        api
          .getAlphaFoldKinomeProtein(resolvedAcc)
          .then((afkRes) => {
            if (!cancelled) setAfkProtein(afkRes);
          })
          .catch((err) => {
            if (!cancelled) {
              setAfkProtein({
                available: false,
                uniprot: resolvedAcc,
                results: [],
                error: err.message || 'AlphaFold Kinome API unavailable.',
              });
            }
          })
          .finally(() => {
            if (!cancelled) setAfkProteinLoading(false);
          });

        // 3) qPTM 3.0 protein-level regulation summary (non-blocking)
        setProtRegLoading(true);
        api
          .getProteinRegulation(resolvedAcc)
          .then((regRes) => {
            if (!cancelled) {
              setProtReg(regRes);
              if (regRes?.error) setProtRegError(regRes.error);
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setProtRegError(err.message || 'Could not fetch qPTM protein summary.');
            }
          })
          .finally(() => {
            if (!cancelled) setProtRegLoading(false);
          });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || 'Failed to load protein record.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [uniprot]);

  const protein = data?.protein || null;
  const rawSites = data?.sites || [];
  const cellularFunctions = data?.cellular_functions || [];
  const ppiRegulations = data?.ppi_regulations || [];
  const partnerInPpi = data?.partner_in_ppi || [];
  const variants = data?.variants || [];
  const kinases = data?.kinases || [];
  const knownSubstrates = data?.known_substrates || [];
  const signatures = data?.signatures || [];

  const isKinase = Boolean(
    afkSummary?.is_kinase ||
      knownSubstrates.length > 0 ||
      (protein?.known_substrate_count ?? 0) > 0
  );

  // Pre-index all 6 modalities by site_id / position
  const { enrichedSites, enrichedBySiteId, enrichedByPosition } = useMemo(() => {
    if (!rawSites.length) {
      return {
        enrichedSites: [],
        enrichedBySiteId: new Map(),
        enrichedByPosition: new Map(),
      };
    }

    // 1. Cellular functions by site_id and position
    const cfBySite = new Map();
    const cfByPos = new Map();
    for (const cf of cellularFunctions) {
      if (cf.site_id) {
        if (!cfBySite.has(cf.site_id)) cfBySite.set(cf.site_id, []);
        cfBySite.get(cf.site_id).push(cf);
      }
      const pos = Number(cf.position);
      if (Number.isFinite(pos)) {
        if (!cfByPos.has(pos)) cfByPos.set(pos, []);
        cfByPos.get(pos).push(cf);
      }
    }

    // 2. PPI regulations by site_id and position
    const ppiBySite = new Map();
    const ppiByPos = new Map();
    for (const p of ppiRegulations) {
      if (p.site_id) {
        if (!ppiBySite.has(p.site_id)) ppiBySite.set(p.site_id, []);
        ppiBySite.get(p.site_id).push(p);
      }
      const pos = Number(p.position);
      if (Number.isFinite(pos)) {
        if (!ppiByPos.has(pos)) ppiByPos.set(pos, []);
        ppiByPos.get(pos).push(p);
      }
    }

    // 3. Curated upstream kinases by site_id and position
    const kinBySite = new Map();
    const kinByPos = new Map();
    for (const k of kinases) {
      if (k.site_id) {
        if (!kinBySite.has(k.site_id)) kinBySite.set(k.site_id, []);
        kinBySite.get(k.site_id).push(k);
      }
      const pos = Number(k.position);
      if (Number.isFinite(pos)) {
        if (!kinByPos.has(pos)) kinByPos.set(pos, []);
        kinByPos.get(pos).push(k);
      }
    }

    // 4. Exact-site PTMsigDB signatures by site_id and position
    const sigBySite = new Map();
    const sigByPos = new Map();
    for (const sg of signatures) {
      if (sg.site_id) {
        if (!sigBySite.has(sg.site_id)) sigBySite.set(sg.site_id, []);
        sigBySite.get(sg.site_id).push(sg);
      }
      const pos = Number(sg.position);
      if (Number.isFinite(pos)) {
        if (!sigByPos.has(pos)) sigByPos.set(pos, []);
        sigByPos.get(pos).push(sg);
      }
    }

    // 5. AlphaFold Kinome predictions by position
    const afkByPos = new Map();
    for (const r of afkProtein?.results || []) {
      const pos = Number(r.unp_residue_number);
      if (!Number.isFinite(pos)) continue;
      const sortedKinases = [...(r.kinases || [])].sort(
        (a, b) => Number(b.score || 0) - Number(a.score || 0)
      );
      afkByPos.set(pos, {
        etd10: Number(r.site_prediction_confidence || 0),
        tier: r.confidence_classification || 'very low',
        topKinase: sortedKinases[0] || null,
        kinases: sortedKinases,
        raw: r,
      });
    }

    // 6. qPTM 3.0 regulated sites by position
    const qptmByPos = new Map();
    const regSites = protReg?.phospho_sites || protReg?.ptm_sites || [];
    for (const rs of regSites) {
      const pos = Number(rs.position ?? rs.pos);
      if (!Number.isFinite(pos)) continue;
      const evCount = Number(rs.event_count ?? rs.condition_count ?? rs.count ?? 1);
      const existing = qptmByPos.get(pos);
      const maxAbs =
        rs.max_abs_log2 !== undefined && rs.max_abs_log2 !== null
          ? Number(rs.max_abs_log2)
          : rs.max_log2 !== undefined && rs.max_log2 !== null
          ? Math.abs(Number(rs.max_log2))
          : null;
      if (!existing) {
        qptmByPos.set(pos, { count: Number.isFinite(evCount) ? evCount : 1, maxAbsLog2: maxAbs });
      } else {
        existing.count += Number.isFinite(evCount) ? evCount : 0;
        if (maxAbs !== null && (existing.maxAbsLog2 === null || maxAbs > existing.maxAbsLog2)) {
          existing.maxAbsLog2 = maxAbs;
        }
      }
    }

    const bySiteId = new Map();
    const byPos = new Map();

    const enriched = rawSites.map((s) => {
      const pos = Number(s.position);

      // Cellular functions
      const cellFuncs = [...(cfBySite.get(s.site_id) || cfByPos.get(pos) || [])].sort(
        (a, b) => Number(b.prediction_score ?? -1) - Number(a.prediction_score ?? -1)
      );
      const hcCellFuncs = cellFuncs.filter((c) => c.is_high_confidence || c.is_psp_known);
      const maxCellFuncScore =
        cellFuncs.length > 0 && cellFuncs[0].prediction_score !== null && cellFuncs[0].prediction_score !== undefined
          ? Number(cellFuncs[0].prediction_score)
          : null;
      const topCellFunc = cellFuncs[0] || null;

      // Fallback HC slugs from site.hc_cell_funcs string if needed
      const hcCellFuncSlugs =
        hcCellFuncs.length > 0
          ? hcCellFuncs.map((c) => c.process_slug)
          : String(s.hc_cell_funcs || '')
              .split(',')
              .map((x) => x.trim())
              .filter((slug) => Boolean(slug && PROCESS_MAP[slug]));

      // PPIs
      const ppis = [...(ppiBySite.get(s.site_id) || ppiByPos.get(pos) || [])].sort(
        (a, b) => Math.abs(Number(b.beta || 0)) - Math.abs(Number(a.beta || 0))
      );
      let ppiMaxAbsBeta = 0;
      let hasStab = false;
      let hasDestab = false;
      let hasDirectInterface = Boolean(s.is_interface);
      for (const p of ppis) {
        const b = Number(p.beta || 0);
        if (Math.abs(b) > ppiMaxAbsBeta) ppiMaxAbsBeta = Math.abs(b);
        if (b > 0) hasStab = true;
        else if (b < 0) hasDestab = true;
        if (p.is_direct_interface || p.is_interface_psite) hasDirectInterface = true;
      }
      const ppiDirection =
        hasStab && hasDestab
          ? 'mixed'
          : hasStab
          ? 'stabilizing'
          : hasDestab
          ? 'destabilizing'
          : null;
      const topPpiPartner = ppis[0] || null;

      // qPTM & PTMsigDB
      const qptmEntry = qptmByPos.get(pos) || null;
      const qptmEventsCount = qptmEntry ? qptmEntry.count : 0;
      const qptmMaxAbsLog2 = qptmEntry ? qptmEntry.maxAbsLog2 : null;
      const siteSignatures = sigBySite.get(s.site_id) || sigByPos.get(pos) || [];

      // Kinases (Curated + AFK)
      const curatedKinases = kinBySite.get(s.site_id) || kinByPos.get(pos) || [];
      const afkPrediction = afkByPos.get(pos) || null;

      // Variants (±7 aa window, exact vs flanking, pathogenic)
      const nearbyVariants = variants
        .filter(
          (v) =>
            v.nearest_site_id === s.site_id ||
            (Number.isFinite(Number(v.position)) && Math.abs(Number(v.position) - pos) <= 7)
        )
        .map((v) => ({
          ...v,
          rel_distance: Number.isFinite(Number(v.position)) ? Number(v.position) - pos : null,
        }));
      const exactVariants = nearbyVariants.filter((v) => Number(v.position) === pos);
      const pathogenicVariants = nearbyVariants.filter((v) => {
        const sig = String(v.clinical_significance || '').toLowerCase();
        return sig === 'lp/p' || (sig.includes('pathogenic') && !sig.includes('benign'));
      });

      // Decoded structure labels
      const { exposureLabel, ssLabel, disorderLabel } = decodeStructure(s);

      // 6-modality evidence flags
      const afkStrong = Boolean(
        afkPrediction &&
          (afkPrediction.etd10 >= 1.75 ||
            (afkPrediction.topKinase && Number(afkPrediction.topKinase.score || 0) >= 0.25))
      );

      const evidenceFlags = {
        func: s.functional_score !== null && s.functional_score !== undefined && Number(s.functional_score) >= 0.5,
        cellFunc: hcCellFuncSlugs.length > 0 || Boolean(s.has_hc_cell_func),
        ppi: ppis.length > 0 || (s.ppi_reg_count || 0) > 0,
        reg: qptmEventsCount > 0 || siteSignatures.length > 0,
        kinase: curatedKinases.length > 0 || afkStrong,
        variant:
          pathogenicVariants.length > 0 ||
          exactVariants.length > 0 ||
          (s.nearby_pathogenic_variants || 0) > 0,
      };

      const evidenceCount = Object.values(evidenceFlags).filter(Boolean).length;

      const item = {
        ...s,
        evidenceFlags,
        evidenceCount,
        cellFuncs,
        hcCellFuncs,
        hcCellFuncSlugs,
        maxCellFuncScore,
        topCellFunc,
        ppis,
        ppiMaxAbsBeta,
        ppiDirection,
        topPpiPartner,
        hasDirectInterface,
        qptmEventsCount,
        qptmMaxAbsLog2,
        siteSignatures,
        curatedKinases,
        afkPrediction,
        nearbyVariants,
        exactVariants,
        pathogenicVariants,
        exposureLabel,
        ssLabel,
        disorderLabel,
      };

      bySiteId.set(s.site_id, item);
      if (!byPos.has(pos)) byPos.set(pos, item);
      return item;
    });

    return {
      enrichedSites: enriched,
      enrichedBySiteId: bySiteId,
      enrichedByPosition: byPos,
    };
  }, [rawSites, cellularFunctions, ppiRegulations, variants, kinases, signatures, afkProtein, protReg]);

  return {
    data,
    loading,
    error,
    protein,
    sites: rawSites,
    enrichedSites,
    enrichedBySiteId,
    enrichedByPosition,
    cellularFunctions,
    ppiRegulations,
    partnerInPpi,
    variants,
    kinases,
    knownSubstrates,
    signatures,
    isKinase,
    afkSummary,
    afkProtein,
    afkProteinLoading,
    protReg,
    protRegLoading,
    protRegError,
  };
}
