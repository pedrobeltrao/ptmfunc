/**
 * PTMfunc Static + Direct-CORS Data Client and shared scientific formatting utilities.
 *
 * Loads pre-exported JSON assets from `${import.meta.env.BASE_URL}data/` and queries
 * CORS-enabled public scientific APIs (AlphaFold DB v6, qPTM 3.0, EBI Proteins Variation)
 * directly from the browser with in-memory caching — zero backend required.
 */

const RAW_BASE = import.meta.env.BASE_URL || './';
const DATA_BASE = `${RAW_BASE.endsWith('/') ? RAW_BASE : `${RAW_BASE}/`}data`;

const SITE_QUERY_RES_RE =
  /^([A-Za-z0-9][A-Za-z0-9-]{1,20})[_\s:.-]+[pP]?([STYsty])(\d+)(?:_[A-Za-z0-9]+)?$/;
const SITE_QUERY_POS_RE = /^([A-Za-z0-9][A-Za-z0-9-]{1,20})[_\s:.-]+(\d+)$/;
const SITE_TOKEN_RES_RE = /^[pP]?([STYsty])(\d+)(?:_[A-Za-z0-9]+)?$/;
const UNIPROT_ISOFORM_RE =
  /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})-\d+$/i;

function stripIsoform(token) {
  const m = UNIPROT_ISOFORM_RE.exec(token);
  return m ? m[1].toUpperCase() : token.toUpperCase();
}

/* -------------------------------------------------------------------------- */
/* Pure-JS MD5 (RFC 1321, UTF-8) for deterministic 2-hex-char protein buckets */
/* -------------------------------------------------------------------------- */

const MD5_K = new Int32Array(64);
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
for (let i = 0; i < 64; i += 1) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0;
}

export function md5Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLen >>> 0, true);
  dv.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301 | 0;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476 | 0;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) & 15;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) & 15;
      }
      const m = dv.getInt32(offset + g * 4, true);
      const sum = (a + f + MD5_K[i] + m) | 0;
      const shift = MD5_S[i];
      const rot = (sum << shift) | (sum >>> (32 - shift));
      a = d;
      d = c;
      c = b;
      b = (b + rot) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setInt32(0, a0, true);
  outDv.setInt32(4, b0, true);
  outDv.setInt32(8, c0, true);
  outDv.setInt32(12, d0, true);
  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/* -------------------------------------------------------------------------- */
/* Helpers & In-Memory Caches                                                 */
/* -------------------------------------------------------------------------- */

function toFloat(val) {
  if (val === null || val === undefined || val === '' || val === 'NA' || val === 'NaN') {
    return null;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toInt(val) {
  if (val === null || val === undefined || val === '' || val === 'NA') return null;
  const n = parseInt(val, 10);
  return Number.isFinite(n) ? n : null;
}

async function fetchStaticJson(relPath) {
  const res = await fetch(`${DATA_BASE}/${relPath}`);
  if (!res.ok) {
    throw new Error(`Failed to load static data (${relPath}: HTTP ${res.status})`);
  }
  return res.json();
}

let statsPromise = null;
let searchIndexPromise = null;
let searchIndexCache = null;
let exploreIndexPromise = null;
const bucketCache = new Map();
const alphaFoldMetaCache = new Map();
const alphaFoldCifCache = new Map();
const qptmProteinCache = new Map();
const qptmSiteCache = new Map();
const ebiVariantsCache = new Map();
const afkProteinCache = new Map();
const afkSiteCache = new Map();
const afkSummaryCache = new Map();
const afkSubstratesCache = new Map();

const AFK_API_BASE = 'https://alphafold.ebi.ac.uk/api';

function loadSearchIndex() {
  if (!searchIndexPromise) {
    searchIndexPromise = fetchStaticJson('search_index.json')
      .then((raw) => {
        const fields = raw.fields || [];
        const rows = raw.rows || [];
        const idx = Object.fromEntries(fields.map((f, i) => [f, i]));
        const iKnownSub = idx.known_substrate_count !== undefined ? idx.known_substrate_count : 10;

        const all = [];
        const byUniprot = new Map();
        const byGene = new Map();
        const byGeneAll = new Map();

        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i];
          const uniprot = r[idx.uniprot] || '';
          const geneName = r[idx.gene_name] || '';
          const geneSynonyms = r[idx.gene_synonyms] || '';
          const entryName = r[idx.entry_name] || '';
          const proteinName = r[idx.protein_name] || '';
          const siteCount = r[idx.site_count] ?? 0;
          const maxScore = r[idx.max_functional_score] ?? null;
          const cellFuncSiteCount = r[idx.cell_func_site_count] ?? 0;
          const ppiRegCount = r[idx.ppi_reg_count] ?? 0;
          const variantNearSiteCount = r[idx.variant_near_site_count] ?? 0;
          const knownSubstrateCount = r[iKnownSub] ?? 0;

          const uniprotUp = String(uniprot).toUpperCase();
          const geneUp = String(geneName).toUpperCase();
          const synUp = String(geneSynonyms).toUpperCase();
          const synTokens = synUp ? synUp.split(/[\s;,]+/).filter(Boolean) : [];

          const obj = {
            uniprot,
            gene_name: geneName,
            gene_synonyms: geneSynonyms,
            entry_name: entryName,
            protein_name: proteinName,
            species_id: 9606,
            site_count: siteCount,
            max_functional_score: maxScore,
            cell_func_site_count: cellFuncSiteCount,
            ppi_reg_count: ppiRegCount,
            variant_near_site_count: variantNearSiteCount,
            known_substrate_count: knownSubstrateCount,
            _u: uniprotUp,
            _g: geneUp,
            _syn: synUp,
            _synTokens: synTokens,
            _e: String(entryName).toUpperCase(),
            _p: String(proteinName).toUpperCase(),
          };
          all.push(obj);

          if (uniprotUp && !byUniprot.has(uniprotUp)) {
            byUniprot.set(uniprotUp, obj);
          }
          if (geneUp) {
            if (!byGene.has(geneUp)) byGene.set(geneUp, obj);
            if (!byGeneAll.has(geneUp)) byGeneAll.set(geneUp, []);
            byGeneAll.get(geneUp).push(obj);
          }
        }

        const resolved = { all, byUniprot, byGene, byGeneAll };
        searchIndexCache = resolved;
        return resolved;
      })
      .catch((err) => {
        searchIndexPromise = null;
        throw err;
      });
  }
  return searchIndexPromise;
}

function loadExploreIndex() {
  if (!exploreIndexPromise) {
    exploreIndexPromise = fetchStaticJson('explore_index.json')
      .then((raw) => {
        const fields = raw.fields || [];
        const rows = raw.rows || [];
        const idx = Object.fromEntries(fields.map((f, i) => [f, i]));

        const bySiteKey = new Map();
        const bySiteId = new Map();
        const byUniprot = new Map();

        const iSiteId = idx.site_id;
        const iSiteKey = idx.site_key;
        const iUniprot = idx.uniprot;

        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i];
          const sid = r[iSiteId];
          const skey = r[iSiteKey];
          const uni = r[iUniprot];
          if (sid) bySiteId.set(sid, r);
          if (skey) bySiteKey.set(String(skey).toUpperCase(), r);
          if (uni) {
            const u = String(uni).toUpperCase();
            if (!byUniprot.has(u)) byUniprot.set(u, []);
            byUniprot.get(u).push(r);
          }
        }

        return { fields, rows, idx, bySiteKey, bySiteId, byUniprot };
      })
      .catch((err) => {
        exploreIndexPromise = null;
        throw err;
      });
  }
  return exploreIndexPromise;
}

function exploreRowToObject(row, fields) {
  const obj = {};
  for (let i = 0; i < fields.length; i += 1) {
    obj[fields[i]] = row[i];
  }
  return obj;
}

function loadProteinBucket(bucket) {
  if (!bucketCache.has(bucket)) {
    const p = fetchStaticJson(`proteins/${bucket}.json`).catch((err) => {
      bucketCache.delete(bucket);
      throw err;
    });
    bucketCache.set(bucket, p);
  }
  return bucketCache.get(bucket);
}

function stripSearchMeta(p) {
  return {
    uniprot: p.uniprot,
    gene_name: p.gene_name,
    gene_synonyms: p.gene_synonyms,
    entry_name: p.entry_name,
    protein_name: p.protein_name,
    species_id: p.species_id,
    site_count: p.site_count,
    max_functional_score: p.max_functional_score,
    cell_func_site_count: p.cell_func_site_count,
    ppi_reg_count: p.ppi_reg_count,
    variant_near_site_count: p.variant_near_site_count,
    known_substrate_count: p.known_substrate_count ?? 0,
  };
}

function synthesizeEmptyProtein(stub) {
  return {
    protein: {
      uniprot: stub.uniprot,
      species_id: 9606,
      entry_name: stub.entry_name || '',
      gene_name: stub.gene_name || stub.uniprot,
      gene_synonyms: stub.gene_synonyms || '',
      protein_name: stub.protein_name || '',
      length: null,
      subcellular_location: null,
      function_summary: null,
      domains: [],
      site_count: 0,
      high_score_site_count: 0,
      max_functional_score: null,
      cell_func_site_count: 0,
      ppi_reg_count: 0,
      variant_near_site_count: 0,
      known_substrate_count: stub.known_substrate_count ?? 0,
    },
    sites: [],
    cellular_functions: [],
    ppi_regulations: [],
    partner_in_ppi: [],
    variants: [],
    kinases: [],
    known_substrates: [],
    signatures: [],
  };
}

function filterAndSortExploreRows(index, params = {}) {
  const { rows, idx } = index;
  const qClean = params.q ? String(params.q).trim().toUpperCase() : '';
  const minScore =
    params.min_score !== undefined && params.min_score !== '' && params.min_score !== null
      ? Number(params.min_score)
      : null;
  const maxScore =
    params.max_score !== undefined && params.max_score !== '' && params.max_score !== null
      ? Number(params.max_score)
      : null;
  const residues = params.residue
    ? new Set(
        String(params.residue)
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    : null;
  const processSlug = params.process ? String(params.process).trim().toLowerCase() : '';
  const hcOnly = Boolean(params.hc_only);
  const hasPpi = Boolean(params.has_ppi);
  const ppiDirection = params.ppi_direction
    ? String(params.ppi_direction).trim().toLowerCase()
    : '';
  const hotspotOnly = Boolean(params.hotspot_only);
  const interfaceOnly = Boolean(params.interface_only);
  const hasVariant = Boolean(params.has_variant);
  const hasKinase = Boolean(params.has_kinase);
  const pspOnly = Boolean(params.psp_only);

  const iSiteKey = idx.site_key;
  const iUniprot = idx.uniprot;
  const iGene = idx.gene_name;
  const iPos = idx.position;
  const iRes = idx.residue;
  const iScore = idx.functional_score;
  const iPsp = idx.is_known_psp;
  const iHotspot = idx.is_hotspot;
  const iInterface = idx.is_interface;
  const iHasCf = idx.has_cell_func;
  const iHasHc = idx.has_hc_cell_func;
  const iHcFuncs = idx.hc_cell_funcs;
  const iAllFuncs = idx.all_cell_funcs;
  const iPpiCount = idx.ppi_reg_count;
  const iKinaseCount = idx.kinase_count;
  const iVarCount = idx.nearby_pathogenic_variants;
  const iPpiDir = idx.ppi_dir_flags;

  const filtered = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];

    if (qClean) {
      const g = r[iGene] ? String(r[iGene]).toUpperCase() : '';
      const u = r[iUniprot] ? String(r[iUniprot]).toUpperCase() : '';
      const sk = r[iSiteKey] ? String(r[iSiteKey]).toUpperCase() : '';
      if (!g.includes(qClean) && !u.includes(qClean) && !sk.includes(qClean)) continue;
    }

    if (minScore !== null) {
      const sc = r[iScore];
      if (sc === null || sc === undefined || sc < minScore) continue;
    }

    if (maxScore !== null) {
      const sc = r[iScore];
      if (sc === null || sc === undefined || sc > maxScore) continue;
    }

    if (residues && residues.size > 0) {
      if (!residues.has(String(r[iRes] || '').toUpperCase())) continue;
    }

    if (processSlug) {
      const srcStr = !hcOnly && iAllFuncs !== undefined ? r[iAllFuncs] : r[iHcFuncs];
      if (!srcStr) continue;
      const tokens = String(srcStr).toLowerCase().split(',');
      let matched = false;
      for (let t = 0; t < tokens.length; t += 1) {
        if (tokens[t].trim() === processSlug) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    } else if (hcOnly) {
      if (!r[iHasHc]) continue;
    } else if (params.has_cell_func && !r[iHasCf]) {
      continue;
    }

    if (hasPpi && !(r[iPpiCount] > 0)) continue;

    if (ppiDirection) {
      const flags = r[iPpiDir] || 0;
      if (ppiDirection === 'stabilizing' && (flags & 1) === 0) continue;
      if (ppiDirection === 'destabilizing' && (flags & 2) === 0) continue;
    }

    if (hotspotOnly && !r[iHotspot]) continue;
    if (interfaceOnly && !r[iInterface]) continue;
    if (hasVariant && !(r[iVarCount] > 0)) continue;
    if (hasKinase && !(r[iKinaseCount] > 0)) continue;
    if (pspOnly && !r[iPsp]) continue;

    filtered.push(r);
  }

  const sortBy = params.sort_by || 'functional_score';
  const sortDir = String(params.sort_dir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
  const sortIdx = idx[sortBy] !== undefined ? idx[sortBy] : iScore;
  const isStringSort = sortBy === 'gene_name' || sortBy === 'uniprot' || sortBy === 'site_key';

  // Skip re-sorting when already in default order (functional_score DESC)
  if (!(sortBy === 'functional_score' && sortDir === -1)) {
    filtered.sort((a, b) => {
      const av = a[sortIdx];
      const bv = b[sortIdx];
      const aNull = av === null || av === undefined || av === '';
      const bNull = bv === null || bv === undefined || bv === '';
      if (aNull && bNull) {
        // Tie-break by uniprot ASC, position ASC
        const ua = String(a[iUniprot] || '');
        const ub = String(b[iUniprot] || '');
        if (ua !== ub) return ua < ub ? -1 : 1;
        return (a[iPos] || 0) - (b[iPos] || 0);
      }
      if (aNull) return 1; // NULLS LAST
      if (bNull) return -1;
      if (isStringSort) {
        const cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return cmp * sortDir;
      } else {
        const diff = Number(av) - Number(bv);
        if (diff !== 0) return diff * sortDir;
      }
      const ua = String(a[iUniprot] || '');
      const ub = String(b[iUniprot] || '');
      if (ua !== ub) return ua < ub ? -1 : 1;
      return (a[iPos] || 0) - (b[iPos] || 0);
    });
  }

  return filtered;
}

function emptyEbiResult(acc) {
  return {
    available: true,
    uniprot: acc,
    window: 7,
    summary: {
      total_protein_variants: 0,
      near_site_variant_count: 0,
      exact_site_variant_count: 0,
      pathogenic_count: 0,
      clinvar_pathogenic_count: 0,
      cosmic_count: 0,
      tcga_count: 0,
      gnomad_count: 0,
      somatic_count: 0,
    },
    variants: [],
    truncated: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Public API Client                                                          */
/* -------------------------------------------------------------------------- */

export const api = {
  preloadSearchIndex: () => loadSearchIndex(),

  getGeneSymbol: (uniprot) => {
    if (!searchIndexCache || !uniprot) return null;
    const key = stripIsoform(String(uniprot).trim());
    const rec = searchIndexCache.byUniprot.get(key);
    return rec?.gene_name || null;
  },

  resolveGeneSymbols: async (uniprots = []) => {
    const index = await loadSearchIndex();
    const resolved = {};
    for (const u of uniprots) {
      const raw = String(u || '').trim().toUpperCase();
      if (!raw) continue;
      const key = stripIsoform(raw);
      const rec = index.byUniprot.get(raw) || index.byUniprot.get(key);
      if (rec?.gene_name) {
        resolved[raw] = rec.gene_name;
      }
    }
    return resolved;
  },

  getStats: () => {
    if (!statsPromise) {
      statsPromise = fetchStaticJson('stats.json').catch((err) => {
        statsPromise = null;
        throw err;
      });
    }
    return statsPromise;
  },

  search: async (q, { limit = 15 } = {}) => {
    const rawQ = String(q || '').trim();
    if (!rawQ) return { query: rawQ, proteins: [], sites: [] };

    const index = await loadSearchIndex();
    let proteinQuery = rawQ;
    const sites = [];

    // 1) Detect site query (e.g. "TP53 S15", "TP53 pS15", "P04637_S15", "P04637-1_S15", "TP53 15")
    const mRes = SITE_QUERY_RES_RE.exec(rawQ);
    const mPos = mRes ? null : SITE_QUERY_POS_RE.exec(rawQ);
    if (mRes || mPos) {
      const rawProtTok = (mRes ? mRes[1] : mPos[1]).toUpperCase();
      const protTok = stripIsoform(rawProtTok);
      const resTok = mRes ? mRes[2].toUpperCase() : null;
      const posInt = parseInt(mRes ? mRes[3] : mPos[2], 10);
      proteinQuery = protTok;

      const matchedAccs = [];
      const seenAcc = new Set();
      const byU = index.byUniprot.get(rawProtTok) || index.byUniprot.get(protTok);
      if (byU) {
        matchedAccs.push(byU.uniprot);
        seenAcc.add(byU.uniprot);
      }
      const byG = index.byGeneAll.get(rawProtTok) || index.byGeneAll.get(protTok) || [];
      for (let i = 0; i < byG.length && matchedAccs.length < 5; i += 1) {
        if (!seenAcc.has(byG[i].uniprot)) {
          matchedAccs.push(byG[i].uniprot);
          seenAcc.add(byG[i].uniprot);
        }
      }

      const protPayloads = await Promise.all(
        matchedAccs.map((acc) => api.getProtein(acc).catch(() => null))
      );
      for (const payload of protPayloads) {
        if (!payload || !Array.isArray(payload.sites)) continue;
        const pInfo = payload.protein || {};
        for (const s of payload.sites) {
          if (Number(s.position) === posInt && (!resTok || String(s.residue).toUpperCase() === resTok)) {
            sites.push({
              ...s,
              gene_name: pInfo.gene_name || s.uniprot,
              protein_name: pInfo.protein_name || '',
            });
          }
        }
      }
      sites.sort((a, b) => (b.functional_score ?? -1) - (a.functional_score ?? -1));
    }

    // 2) Fast ranked client-side protein search
    const pqUp = proteinQuery.toUpperCase();
    const exact = [];
    const prefixPrimary = [];
    const prefixSynonym = [];
    const substring = [];

    for (let i = 0; i < index.all.length; i += 1) {
      const p = index.all[i];
      if (p._u === pqUp || p._g === pqUp) {
        exact.push(p);
      } else if (p._g.startsWith(pqUp) || p._u.startsWith(pqUp)) {
        prefixPrimary.push(p);
      } else if (p._synTokens.some((tok) => tok.startsWith(pqUp))) {
        prefixSynonym.push(p);
      } else if (
        p._g.includes(pqUp) ||
        p._u.includes(pqUp) ||
        p._syn.includes(pqUp) ||
        p._e.includes(pqUp) ||
        p._p.includes(pqUp)
      ) {
        substring.push(p);
      }
    }

    prefixPrimary.sort((a, b) => {
      const ag = a._g.startsWith(pqUp) ? 0 : 1;
      const bg = b._g.startsWith(pqUp) ? 0 : 1;
      if (ag !== bg) return ag - bg;
      if (a._g.length !== b._g.length) return a._g.length - b._g.length;
      return (b.site_count || 0) - (a.site_count || 0);
    });

    const proteins = [];
    const seen = new Set();
    const buckets = [exact, prefixPrimary, prefixSynonym, substring];
    for (let b = 0; b < buckets.length && proteins.length < limit; b += 1) {
      const arr = buckets[b];
      for (let i = 0; i < arr.length && proteins.length < limit; i += 1) {
        if (!seen.has(arr[i].uniprot)) {
          seen.add(arr[i].uniprot);
          proteins.push(stripSearchMeta(arr[i]));
        }
      }
    }

    return {
      query: rawQ,
      proteins,
      sites: sites.slice(0, limit),
    };
  },

  getProtein: async (uniprotOrGene) => {
    const ident = String(uniprotOrGene || '').trim();
    if (!ident) throw new Error('Protein identifier is required');
    const identUp = ident.toUpperCase();

    const index = await loadSearchIndex();
    const stub = index.byUniprot.get(identUp) || index.byGene.get(identUp) || null;
    const acc = stub ? stub.uniprot : identUp;

    const bucket = md5Hex(acc).slice(0, 2);
    const bucketData = await loadProteinBucket(bucket);
    const record = bucketData[acc];

    if (record) {
      return {
        protein: record.protein,
        sites: record.sites || [],
        cellular_functions: record.cellular_functions || [],
        ppi_regulations: record.ppi_regulations || [],
        partner_in_ppi: record.partner_in_ppi || [],
        variants: record.variants || [],
        kinases: record.kinases || [],
        known_substrates: record.known_substrates || [],
        signatures: record.signatures || [],
      };
    }

    if (stub) {
      return synthesizeEmptyProtein(stub);
    }

    throw new Error(`Protein '${uniprotOrGene}' not found`);
  },

  getSite: async (siteId) => {
    const rawId = String(siteId || '').trim();
    if (!rawId) throw new Error('Site identifier is required');
    const uniprot = rawId.split('_')[0].toUpperCase();
    const data = await api.getProtein(uniprot);

    const rawUp = rawId.toUpperCase();
    const site = (data.sites || []).find(
      (s) =>
        s.site_id === rawId ||
        String(s.site_key || '').toUpperCase() === rawUp ||
        `${s.uniprot}_${s.residue}${s.position}`.toUpperCase() === rawUp
    );
    if (!site) {
      throw new Error(`Site '${siteId}' not found`);
    }

    const sid = site.site_id;
    const features = site.features || {};
    const groupedFeatures = site.grouped_features || site.features_by_pillar || {};

    return {
      site,
      protein: data.protein,
      features,
      features_by_pillar: groupedFeatures,
      grouped_features: groupedFeatures,
      cellular_functions: (data.cellular_functions || []).filter((c) => c.site_id === sid),
      ppi_regulations: (data.ppi_regulations || []).filter((p) => p.site_id === sid),
      kinases: (data.kinases || []).filter((k) => k.site_id === sid),
      signatures: (data.signatures || []).filter((sg) => sg.site_id === sid),
      variants: (data.variants || []).filter((v) => v.nearest_site_id === sid),
    };
  },

  explore: async (params = {}) => {
    const index = await loadExploreIndex();
    const filtered = filterAndSortExploreRows(index, params);

    const page = Math.max(1, parseInt(params.page, 10) || 1);
    const pageSize = Math.max(1, Math.min(200, parseInt(params.page_size, 10) || 50));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    const slice = filtered.slice(start, start + pageSize);
    const items = slice.map((row) => exploreRowToObject(row, index.fields));

    return {
      total,
      page,
      page_size: pageSize,
      total_pages: totalPages,
      items,
    };
  },

  exportExploreCsv: async (params = {}) => {
    const index = await loadExploreIndex();
    const filtered = filterAndSortExploreRows(index, params);
    const limit = Math.min(filtered.length, 50000);
    const headers = [
      'site_id',
      'site_key',
      'uniprot',
      'gene_name',
      'position',
      'residue',
      'functional_score',
      'is_known_psp',
      'spectral_counts',
      'w0_mya',
      'is_hotspot',
      'is_interface',
      'hc_cell_funcs',
      'ppi_reg_count',
      'kinase_count',
      'nearby_pathogenic_variants',
    ];
    const headerIndices = headers.map((h) => index.idx[h]);
    const lines = [headers.join(',')];

    for (let i = 0; i < limit; i += 1) {
      const r = filtered[i];
      const cols = headerIndices.map((colIdx) => {
        const val = colIdx !== undefined ? r[colIdx] : '';
        if (val === null || val === undefined) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      });
      lines.push(cols.join(','));
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ptmfunc_sites.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  batchLookup: async (queries = []) => {
    const cleaned = [];
    const seen = new Set();
    for (const q of queries) {
      const qs = String(q || '').trim();
      if (qs && !seen.has(qs)) {
        seen.add(qs);
        cleaned.push(qs);
        if (cleaned.length >= 500) break;
      }
    }

    const parseBatchEntry = (raw) => {
      let queryCore = raw;
      let userLog2fc = null;

      // Multi-column TSV or CSV line
      let cols = null;
      if (raw.includes('\t')) {
        cols = raw.split('\t').map((c) => c.trim()).filter((c) => c.length > 0);
      } else if (raw.includes(',')) {
        cols = raw.split(',').map((c) => c.trim()).filter((c) => c.length > 0);
      }

      if (cols && cols.length >= 2) {
        const c0 = cols[0];
        const c1 = cols[1];
        const c0IsSite = SITE_QUERY_RES_RE.test(c0) || SITE_QUERY_POS_RE.test(c0);
        const c1IsSiteTok = SITE_TOKEN_RES_RE.test(c1) || /^\d+$/.test(c1);

        if (c0IsSite) {
          queryCore = c0;
          const fc = toFloat(c1);
          if (fc !== null) userLog2fc = fc;
        } else if (c1IsSiteTok) {
          queryCore = `${c0} ${c1}`;
          if (cols.length >= 3) {
            const fc = toFloat(cols[2]);
            if (fc !== null) userLog2fc = fc;
          }
        } else {
          queryCore = c0;
          const fc = toFloat(c1);
          if (fc !== null) userLog2fc = fc;
        }
      } else {
        // Whitespace-separated line with optional trailing numeric log2FC
        const parts = raw.split(/\s+/).filter(Boolean);
        if (parts.length >= 3) {
          const fc = toFloat(parts[2]);
          if (fc !== null && (SITE_TOKEN_RES_RE.test(parts[1]) || /^\d+$/.test(parts[1]))) {
            queryCore = `${parts[0]} ${parts[1]}`;
            userLog2fc = fc;
          }
        } else if (parts.length === 2) {
          const p0IsSite = SITE_QUERY_RES_RE.test(parts[0]) || SITE_QUERY_POS_RE.test(parts[0]);
          const fc = toFloat(parts[1]);
          if (p0IsSite && fc !== null) {
            queryCore = parts[0];
            userLog2fc = fc;
          }
        }
      }

      return { queryCore, userLog2fc };
    };

    const [searchIdx, exploreIdx] = await Promise.all([loadSearchIndex(), loadExploreIndex()]);
    const { fields, idx, bySiteKey, bySiteId, byUniprot } = exploreIdx;
    const iPos = idx.position;
    const iRes = idx.residue;

    const results = [];
    const unmatched = [];

    for (const q of cleaned) {
      const { queryCore, userLog2fc } = parseBatchEntry(q);
      const qUp = queryCore.toUpperCase();
      let matchedRows = [];

      // 1) Direct site_key or site_id match
      const direct = bySiteKey.get(qUp) || bySiteId.get(queryCore);
      if (direct) {
        matchedRows = [direct];
      } else {
        // 2) Site query (e.g. "TP53 S15", "TP53 pS15", "P04637_pS15", "TP53_S15_M1", "P04637-1_S15")
        const mRes = SITE_QUERY_RES_RE.exec(queryCore);
        const mPos = mRes ? null : SITE_QUERY_POS_RE.exec(queryCore);
        if (mRes || mPos) {
          const rawProtTok = (mRes ? mRes[1] : mPos[1]).toUpperCase();
          const protTok = stripIsoform(rawProtTok);
          const resTok = mRes ? mRes[2].toUpperCase() : null;
          const posInt = parseInt(mRes ? mRes[3] : mPos[2], 10);
          const stub =
            searchIdx.byUniprot.get(rawProtTok) ||
            searchIdx.byGene.get(rawProtTok) ||
            searchIdx.byUniprot.get(protTok) ||
            searchIdx.byGene.get(protTok);
          const acc = stub ? stub.uniprot.toUpperCase() : protTok;
          const protRows = byUniprot.get(acc) || [];
          matchedRows = protRows.filter(
            (r) =>
              Number(r[iPos]) === posInt &&
              (!resTok || String(r[iRes] || '').toUpperCase() === resTok)
          );
        } else {
          // 3) Bare protein lookup (UniProt with optional isoform or gene symbol)
          const protTok = stripIsoform(qUp);
          const stub =
            searchIdx.byUniprot.get(qUp) ||
            searchIdx.byGene.get(qUp) ||
            searchIdx.byUniprot.get(protTok) ||
            searchIdx.byGene.get(protTok);
          const acc = stub ? stub.uniprot.toUpperCase() : protTok;
          matchedRows = byUniprot.get(acc) || [];
        }
      }

      if (matchedRows.length > 0) {
        for (const r of matchedRows) {
          const obj = exploreRowToObject(r, fields);
          obj.query = q;
          obj.user_log2fc = userLog2fc;
          obj.kinase_count = obj.kinase_count ?? 0;
          obj.is_known_psp = obj.is_known_psp ?? 0;
          obj.is_hotspot = obj.is_hotspot ?? 0;
          obj.is_interface = obj.is_interface ?? 0;
          obj.ppi_dir_flags = obj.ppi_dir_flags ?? 0;
          results.push(obj);
        }
      } else {
        unmatched.push(q);
      }
    }

    // Default-sort by functional_score DESC NULLS LAST
    results.sort((a, b) => {
      const av = a.functional_score;
      const bv = b.functional_score;
      const aNull = av === null || av === undefined || Number.isNaN(Number(av));
      const bNull = bv === null || bv === undefined || Number.isNaN(Number(bv));
      if (aNull && bNull) {
        const ua = String(a.uniprot || '');
        const ub = String(b.uniprot || '');
        if (ua !== ub) return ua < ub ? -1 : 1;
        return (a.position || 0) - (b.position || 0);
      }
      if (aNull) return 1;
      if (bNull) return -1;
      if (Number(bv) !== Number(av)) return Number(bv) - Number(av);
      const ua = String(a.uniprot || '');
      const ub = String(b.uniprot || '');
      if (ua !== ub) return ua < ub ? -1 : 1;
      return (a.position || 0) - (b.position || 0);
    });

    return {
      total_queries: cleaned.length,
      matched_count: results.length,
      unmatched_count: unmatched.length,
      has_user_log2fc: results.some((r) => r.user_log2fc !== null && r.user_log2fc !== undefined),
      results,
      unmatched,
    };
  },

  /* --- Live Direct-CORS External APIs --- */

  getAlphaFoldMeta: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.reject(new Error('Invalid UniProt accession'));
    if (alphaFoldMetaCache.has(acc)) return alphaFoldMetaCache.get(acc);

    const p = (async () => {
      try {
        const res = await fetch(
          `https://alphafold.ebi.ac.uk/api/prediction/${encodeURIComponent(acc)}`
        );
        if (res.status === 404) {
          return {
            available: false,
            uniprot: acc,
            entryId: null,
            cifUrl: null,
            pdbUrl: null,
            globalMetricValue: null,
            fractionPlddtVeryHigh: null,
            modelCreatedDate: null,
          };
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        const entries = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
        if (entries.length === 0) {
          return {
            available: false,
            uniprot: acc,
            entryId: null,
            cifUrl: null,
            pdbUrl: null,
            globalMetricValue: null,
            fractionPlddtVeryHigh: null,
            modelCreatedDate: null,
          };
        }
        const entry =
          entries.find((e) => String(e.entryId || '').endsWith('-F1')) || entries[0];
        return {
          available: true,
          uniprot: acc,
          entryId: entry.entryId || `AF-${acc}-F1`,
          cifUrl: entry.cifUrl || null,
          pdbUrl: entry.pdbUrl || null,
          bcifUrl: entry.bcifUrl || null,
          paeImageUrl: entry.paeImageUrl || null,
          globalMetricValue: toFloat(entry.globalMetricValue),
          fractionPlddtVeryHigh: toFloat(entry.fractionPlddtVeryHigh),
          fractionPlddtConfident: toFloat(entry.fractionPlddtConfident),
          fractionPlddtLow: toFloat(entry.fractionPlddtLow),
          fractionPlddtVeryLow: toFloat(entry.fractionPlddtVeryLow),
          modelCreatedDate: entry.modelCreatedDate || null,
          latestVersion: entry.latestVersion ?? null,
          uniprotStart: toInt(entry.uniprotStart),
          uniprotEnd: toInt(entry.uniprotEnd),
        };
      } catch (err) {
        alphaFoldMetaCache.delete(acc);
        return {
          available: false,
          uniprot: acc,
          entryId: null,
          cifUrl: null,
          pdbUrl: null,
          globalMetricValue: null,
          fractionPlddtVeryHigh: null,
          modelCreatedDate: null,
          error: `AlphaFold DB upstream error: ${err.message}`,
        };
      }
    })();

    alphaFoldMetaCache.set(acc, p);
    return p;
  },

  getAlphaFoldCifText: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.reject(new Error('Invalid UniProt accession'));
    if (alphaFoldCifCache.has(acc)) return alphaFoldCifCache.get(acc);

    const p = (async () => {
      try {
        const meta = await api.getAlphaFoldMeta(acc);
        if (!meta.available) {
          throw new Error(`AlphaFold structure unavailable for ${acc}`);
        }
        const cifUrl =
          meta.cifUrl || `https://alphafold.ebi.ac.uk/files/AF-${acc}-F1-model_v6.cif`;
        const res = await fetch(cifUrl);
        if (!res.ok) {
          throw new Error(`AlphaFold CIF unavailable (HTTP ${res.status})`);
        }
        const text = await res.text();
        if (!text || text.length < 100) {
          throw new Error('AlphaFold CIF response was empty');
        }
        return text;
      } catch (err) {
        alphaFoldCifCache.delete(acc);
        throw err;
      }
    })();

    alphaFoldCifCache.set(acc, p);
    return p;
  },

  getProteinRegulation: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.reject(new Error('Invalid UniProt accession'));
    if (qptmProteinCache.has(acc)) return qptmProteinCache.get(acc);

    const p = (async () => {
      const [localProt, qptmRes] = await Promise.all([
        api.getProtein(acc).catch(() => null),
        fetch(`https://qptm.omicsbio.info/api/protein.php?uniprot_ac=${encodeURIComponent(acc)}`)
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .catch((err) => ({ _fetchError: err.message })),
      ]);

      const signatures = localProt?.signatures || [];

      if (!qptmRes || qptmRes._fetchError) {
        qptmProteinCache.delete(acc);
        return {
          available: false,
          uniprot: acc,
          gene: null,
          organism: null,
          total_events: 0,
          total_sites: 0,
          total_conditions: 0,
          modifications: [],
          ptm_sites: [],
          phospho_sites: [],
          conditions: [],
          signatures,
          error: `qPTM 3.0 upstream unavailable: ${qptmRes?._fetchError || 'Network error'}`,
        };
      }

      if (typeof qptmRes !== 'object' || qptmRes.error) {
        return {
          available: false,
          uniprot: acc,
          gene: null,
          organism: null,
          total_events: 0,
          total_sites: 0,
          total_conditions: 0,
          modifications: [],
          ptm_sites: [],
          phospho_sites: [],
          conditions: [],
          signatures,
        };
      }

      const rawSites = Array.isArray(qptmRes.ptm_sites) ? qptmRes.ptm_sites : [];
      const phosphoSites = rawSites
        .filter((s) => String(s?.ptm_type || '').toLowerCase().startsWith('phospho'))
        .sort((a, b) => (toInt(a.position) || 0) - (toInt(b.position) || 0));
      const rawConditions = Array.isArray(qptmRes.conditions) ? qptmRes.conditions : [];

      return {
        available: true,
        uniprot: acc,
        gene: qptmRes.gene || null,
        organism: qptmRes.organism || null,
        total_events: toInt(qptmRes.total_events) || 0,
        total_sites: toInt(qptmRes.total_sites) || 0,
        total_conditions: toInt(qptmRes.total_conditions) || 0,
        modifications: qptmRes.modifications || [],
        ptm_sites: rawSites,
        phospho_sites: phosphoSites,
        conditions: rawConditions.slice(0, 200),
        signatures,
      };
    })();

    qptmProteinCache.set(acc, p);
    return p;
  },

  getSiteRegulation: (uniprot, position) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    const pos = toInt(position);
    if (!acc || !pos || pos <= 0) {
      return Promise.reject(new Error('Valid UniProt accession and position are required'));
    }
    const cacheKey = `${acc}:${pos}`;
    if (qptmSiteCache.has(cacheKey)) return qptmSiteCache.get(cacheKey);

    const p = (async () => {
      try {
        const res = await fetch(
          `https://qptm.omicsbio.info/api/site.php?uniprot_ac=${encodeURIComponent(acc)}&position=${encodeURIComponent(pos)}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = await res.json();

        const rawEvents = raw && Array.isArray(raw.events) ? raw.events : [];
        const summaries = raw && Array.isArray(raw.summaries) ? raw.summaries : [];

        const events = [];
        let upCount = 0;
        let downCount = 0;
        const condTypeCounts = {};

        for (let i = 0; i < rawEvents.length; i += 1) {
          const ev = rawEvents[i];
          if (!ev || typeof ev !== 'object') continue;
          const log2Ratio = toFloat(ev.log2_ratio);
          const pValue = toFloat(ev.p_value);
          const fdr = toFloat(ev.fdr);
          const proteomeLog2 = toFloat(ev.proteome_log2_ratio);
          const proteomeP = toFloat(ev.proteome_p_value);
          const ctype = ev.condition_type || 'other';
          condTypeCounts[ctype] = (condTypeCounts[ctype] || 0) + 1;

          if (log2Ratio !== null) {
            if (log2Ratio >= 0.5) upCount += 1;
            else if (log2Ratio <= -0.5) downCount += 1;
          }

          events.push({
            pmid: ev.pmid !== null && ev.pmid !== undefined ? String(ev.pmid) : null,
            uniprot_ac: ev.uniprot_ac || acc,
            gene: ev.gene || null,
            position: toInt(ev.position) || pos,
            ptm_type: ev.ptm_type || null,
            sample: ev.sample || null,
            sample_type: ev.sample_type || null,
            condition: ev.condition || null,
            detail_condition: ev.detail_condition || null,
            condition_type: ctype,
            condition_perturbation: ev.condition_perturbation || null,
            condition_factor: ev.condition_factor || null,
            condition_ontology_id: ev.condition_ontology_id || null,
            resource_title: ev.resource_title || null,
            label_method: ev.label_method || null,
            enrichment_method: ev.enrichment_method || null,
            log2_ratio: log2Ratio,
            p_value: pValue,
            fdr,
            fdr_flag: Boolean(ev.fdr_flag),
            proteome_log2_ratio: proteomeLog2,
            proteome_p_value: proteomeP,
            has_time_course: Boolean(ev.has_time_course),
            stars: toInt(ev.stars),
            qptm_count: toInt(ev.qptm_count),
            in_psp: Boolean(ev.in_psp),
          });
        }

        events.sort((a, b) => {
          const aNull = a.log2_ratio === null;
          const bNull = b.log2_ratio === null;
          if (aNull && bNull) return 0;
          if (aNull) return 1;
          if (bNull) return -1;
          return Math.abs(b.log2_ratio) - Math.abs(a.log2_ratio);
        });

        return {
          available: true,
          uniprot: acc,
          position: pos,
          summaries,
          events,
          summary: {
            total_events: events.length,
            upregulated_count: upCount,
            downregulated_count: downCount,
            condition_types: condTypeCounts,
          },
        };
      } catch (err) {
        qptmSiteCache.delete(cacheKey);
        return {
          available: false,
          uniprot: acc,
          position: pos,
          summaries: [],
          events: [],
          summary: {
            total_events: 0,
            upregulated_count: 0,
            downregulated_count: 0,
            condition_types: {},
          },
          error: `qPTM 3.0 upstream unavailable: ${err.message}`,
        };
      }
    })();

    qptmSiteCache.set(cacheKey, p);
    return p;
  },

  getLiveVariants: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.reject(new Error('Invalid UniProt accession'));
    if (ebiVariantsCache.has(acc)) return ebiVariantsCache.get(acc);

    const windowSize = 7;
    const p = (async () => {
      try {
        const [protData, varRes] = await Promise.all([
          api.getProtein(acc).catch(() => null),
          fetch(`https://www.ebi.ac.uk/proteins/api/variation/${encodeURIComponent(acc)}`, {
            headers: { Accept: 'application/json' },
          }),
        ]);

        if (varRes.status === 404) {
          return emptyEbiResult(acc);
        }
        if (!varRes.ok) {
          throw new Error(`HTTP ${varRes.status}`);
        }
        const raw = await varRes.json();
        const features = raw && Array.isArray(raw.features) ? raw.features : [];
        const phosphoSites = protData?.sites || [];

        const sitePositions = [];
        for (const s of phosphoSites) {
          const sp = toInt(s.position);
          if (sp !== null) sitePositions.push([sp, s]);
        }

        const matchedVariants = [];
        let pathogenicCount = 0;
        let clinvarPathogenicCount = 0;
        let cosmicCount = 0;
        let tcgaCount = 0;
        let gnomadCount = 0;
        let somaticCount = 0;
        let exactSiteCount = 0;

        for (let i = 0; i < features.length; i += 1) {
          const feat = features[i];
          if (!feat || typeof feat !== 'object') continue;
          const pos = toInt(feat.begin);
          if (pos === null) continue;

          let nearestSite = null;
          let nearestDist = null;
          for (let j = 0; j < sitePositions.length; j += 1) {
            const [sp, sdict] = sitePositions[j];
            const dist = pos - sp;
            if (Math.abs(dist) <= windowSize) {
              if (nearestDist === null || Math.abs(dist) < Math.abs(nearestDist)) {
                nearestDist = dist;
                nearestSite = sdict;
              }
            }
          }
          if (!nearestSite || nearestDist === null) continue;

          const consequence = String(feat.consequenceType || '');
          const clinSigsRaw = Array.isArray(feat.clinicalSignificances)
            ? feat.clinicalSignificances
            : [];
          const associationsRaw = Array.isArray(feat.association) ? feat.association : [];

          const lowCons = consequence.toLowerCase();
          const isMissense =
            lowCons.includes('missense') ||
            lowCons.includes('nonsense') ||
            lowCons.includes('stop');
          const hasClinical = clinSigsRaw.length > 0 || associationsRaw.length > 0;
          if (!isMissense && !hasClinical) continue;

          const wildType = feat.wildType || '';
          const altSeq = feat.alternativeSequence || '';
          const aaChange = wildType && altSeq ? `${wildType}${pos}${altSeq}` : String(pos);

          const clinLabels = [];
          const clinSeen = new Set();
          let isPathogenic = false;
          let isBenign = false;
          let isClinvarPathogenic = false;
          const sourcesSet = new Set();

          for (const cs of clinSigsRaw) {
            if (!cs || typeof cs !== 'object') continue;
            const ctype = String(cs.type || '').trim();
            const csSources = Array.isArray(cs.sources) ? cs.sources.filter(Boolean).map(String) : [];
            for (const src of csSources) sourcesSet.add(src);
            if (ctype) {
              if (!clinSeen.has(ctype)) {
                clinSeen.add(ctype);
                clinLabels.push(ctype);
              }
              const low = ctype.toLowerCase();
              if (low.includes('pathogenic') && !low.includes('benign')) {
                isPathogenic = true;
                if (csSources.some((s) => s.toLowerCase().includes('clinvar'))) {
                  isClinvarPathogenic = true;
                }
              } else if (low.includes('benign')) {
                isBenign = true;
              }
            }
          }

          const diseases = [];
          for (const assoc of associationsRaw) {
            if (!assoc || typeof assoc !== 'object') continue;
            if (assoc.name && !diseases.includes(String(assoc.name))) {
              diseases.push(String(assoc.name));
            }
            if (assoc.disease && String(assoc.description || '').toLowerCase().includes('disease')) {
              isPathogenic = true;
            }
          }

          const xrefIds = [];
          let hasCosmic = false;
          let hasTcga = false;
          let hasGnomad = false;
          for (const xr of feat.xrefs || []) {
            if (!xr || typeof xr !== 'object') continue;
            const xname = String(xr.name || '');
            const xid = String(xr.id || '');
            if (xname) {
              const lowName = xname.toLowerCase();
              if (lowName.includes('cosmic')) {
                sourcesSet.add('COSMIC');
                hasCosmic = true;
              }
              if (lowName.includes('tcga')) {
                sourcesSet.add('TCGA');
                hasTcga = true;
              }
              if (lowName.includes('gnomad')) {
                sourcesSet.add('gnomAD');
                hasGnomad = true;
              }
              if (lowName.includes('clinvar')) sourcesSet.add('ClinVar');
              if (lowName.includes('dbsnp') || xid.startsWith('rs')) sourcesSet.add('dbSNP');
              if (lowName.includes('uniprot')) sourcesSet.add('UniProt');
            }
            if (xid && !xrefIds.includes(xid) && xrefIds.length < 6) {
              xrefIds.push(xid);
            }
          }

          const somatic = Boolean(feat.somaticStatus);
          let polyphenScore = null;
          let siftScore = null;
          for (const pred of feat.predictions || []) {
            if (!pred || typeof pred !== 'object') continue;
            const alg = String(pred.predAlgorithmNameType || '').toLowerCase();
            if (alg.includes('polyphen') && polyphenScore === null) {
              polyphenScore = toFloat(pred.score);
            } else if (alg.includes('sift') && siftScore === null) {
              siftScore = toFloat(pred.score);
            }
          }

          if (isPathogenic) pathogenicCount += 1;
          if (isClinvarPathogenic) clinvarPathogenicCount += 1;
          if (hasCosmic) cosmicCount += 1;
          if (hasTcga) tcgaCount += 1;
          if (hasGnomad) gnomadCount += 1;
          if (somatic) somaticCount += 1;
          if (nearestDist === 0) exactSiteCount += 1;

          matchedVariants.push({
            position: pos,
            wild_type: wildType,
            alt_aa: altSeq,
            aa_change: aaChange,
            consequence_type: consequence,
            clinical_significances: clinLabels,
            is_pathogenic: isPathogenic,
            is_benign: isBenign,
            somatic_status: somatic,
            sources: Array.from(sourcesSet).sort(),
            diseases: diseases.slice(0, 5),
            xref_ids: xrefIds,
            nearest_site_id: nearestSite.site_id,
            nearest_site_key: nearestSite.site_key,
            nearest_site_position: toInt(nearestSite.position),
            nearest_site_residue: nearestSite.residue,
            distance_to_site: nearestDist,
            abs_distance: Math.abs(nearestDist),
            polyphen_score: polyphenScore,
            sift_score: siftScore,
          });
        }

        matchedVariants.sort((a, b) => {
          if (a.is_pathogenic !== b.is_pathogenic) return a.is_pathogenic ? -1 : 1;
          if (a.abs_distance !== b.abs_distance) return a.abs_distance - b.abs_distance;
          if (a.somatic_status !== b.somatic_status) return a.somatic_status ? -1 : 1;
          return a.position - b.position;
        });

        return {
          available: true,
          uniprot: acc,
          window: windowSize,
          summary: {
            total_protein_variants: features.length,
            near_site_variant_count: matchedVariants.length,
            exact_site_variant_count: exactSiteCount,
            pathogenic_count: pathogenicCount,
            clinvar_pathogenic_count: clinvarPathogenicCount,
            cosmic_count: cosmicCount,
            tcga_count: tcgaCount,
            gnomad_count: gnomadCount,
            somatic_count: somaticCount,
          },
          variants: matchedVariants.slice(0, 500),
          truncated: matchedVariants.length > 500,
        };
      } catch (err) {
        ebiVariantsCache.delete(acc);
        return {
          ...emptyEbiResult(acc),
          available: false,
          error: `EBI Proteins Variation upstream error: ${err.message}`,
        };
      }
    })();

    ebiVariantsCache.set(acc, p);
    return p;
  },

  /**
   * AlphaFold Kinome (Google DeepMind & EMBL-EBI, Dec 2026, CC BY-NC 4.0)
   * Direct-CORS REST client against https://alphafold.ebi.ac.uk/api
   */
  getAlphaFoldKinomeProtein: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.resolve({ available: false, uniprot: '', license: null, results: [] });
    if (afkProteinCache.has(acc)) return afkProteinCache.get(acc);

    const p = (async () => {
      try {
        const res = await fetch(
          `${AFK_API_BASE}/kinase-annotations/${encodeURIComponent(acc)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.status === 404) {
          return { available: false, uniprot: acc, license: null, results: [] };
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.json();
        const results = Array.isArray(raw?.results) ? raw.results : [];
        return {
          available: results.length > 0,
          uniprot: acc,
          license: raw?.license || null,
          results,
        };
      } catch (err) {
        afkProteinCache.delete(acc);
        return {
          available: false,
          uniprot: acc,
          license: null,
          results: [],
          error: `AlphaFold Kinome API unavailable: ${err.message}`,
        };
      }
    })();

    afkProteinCache.set(acc, p);
    return p;
  },

  getAlphaFoldKinomeSite: (uniprot, position) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    const pos = toInt(position);
    if (!acc || pos === null) {
      return Promise.resolve({
        available: false,
        uniprot: acc,
        position: pos,
        license: null,
        result: null,
      });
    }

    // If full protein is already cached, serve directly from protein cache
    if (afkProteinCache.has(acc)) {
      return afkProteinCache.get(acc).then((prot) => {
        const match =
          (prot?.results || []).find((r) => Number(r.unp_residue_number) === pos) || null;
        return {
          available: Boolean(match),
          uniprot: acc,
          position: pos,
          license: prot?.license || null,
          result: match,
        };
      });
    }

    const cacheKey = `${acc}:${pos}`;
    if (afkSiteCache.has(cacheKey)) return afkSiteCache.get(cacheKey);

    const p = (async () => {
      try {
        const res = await fetch(
          `${AFK_API_BASE}/kinase-annotations/${encodeURIComponent(acc)}?residue=${encodeURIComponent(pos)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.status === 404) {
          return { available: false, uniprot: acc, position: pos, license: null, result: null };
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.json();
        const results = Array.isArray(raw?.results) ? raw.results : [];
        const match =
          results.find((r) => Number(r.unp_residue_number) === pos) || results[0] || null;
        return {
          available: Boolean(match),
          uniprot: acc,
          position: pos,
          license: raw?.license || null,
          result: match,
        };
      } catch (err) {
        afkSiteCache.delete(cacheKey);
        return {
          available: false,
          uniprot: acc,
          position: pos,
          license: null,
          result: null,
          error: `AlphaFold Kinome API unavailable: ${err.message}`,
        };
      }
    })();

    afkSiteCache.set(cacheKey, p);
    return p;
  },

  getAlphaFoldKinomeSummary: (uniprot) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) return Promise.resolve({ is_kinase: false });
    if (afkSummaryCache.has(acc)) return afkSummaryCache.get(acc);

    const p = (async () => {
      try {
        const res = await fetch(
          `${AFK_API_BASE}/kinase-summary/${encodeURIComponent(acc)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.status === 404) {
          return { is_kinase: false };
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.json();
        return {
          is_kinase: true,
          ...raw,
        };
      } catch (err) {
        afkSummaryCache.delete(acc);
        return { is_kinase: false, error: err.message };
      }
    })();

    afkSummaryCache.set(acc, p);
    return p;
  },

  getAlphaFoldKinomeSubstrates: (
    uniprot,
    { limit = 50, offset = 0, confidenceThreshold = '' } = {}
  ) => {
    const acc = String(uniprot || '').trim().toUpperCase();
    if (!acc) {
      return Promise.resolve({ available: false, uniprot: '', total: 0, license: null, results: [] });
    }
    const conf = String(confidenceThreshold || '').trim().toLowerCase();
    const cacheKey = `${acc}:${limit}:${offset}:${conf}`;
    if (afkSubstratesCache.has(cacheKey)) return afkSubstratesCache.get(cacheKey);

    const p = (async () => {
      try {
        const params = new URLSearchParams({
          limit: String(limit),
          offset: String(offset),
        });
        if (conf) {
          params.set('confidence_threshold', conf);
        }
        const res = await fetch(
          `${AFK_API_BASE}/kinase-substrates/${encodeURIComponent(acc)}?${params.toString()}`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.status === 404) {
          return { available: false, uniprot: acc, total: 0, license: null, results: [] };
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = await res.json();
        const results = Array.isArray(raw?.results) ? raw.results : [];
        return {
          available: true,
          uniprot: acc,
          total: Number(raw?.total ?? results.length),
          license: raw?.license || null,
          results,
        };
      } catch (err) {
        afkSubstratesCache.delete(cacheKey);
        return {
          available: false,
          uniprot: acc,
          total: 0,
          license: null,
          results: [],
          error: `AlphaFold Kinome substrates unavailable: ${err.message}`,
        };
      }
    })();

    afkSubstratesCache.set(cacheKey, p);
    return p;
  },
};

/* --- AlphaFold Kinome Trust Tiers & Kinase Group Palettes --- */

export const AFK_TRUST_TIERS = [
  {
    key: 'very high',
    label: 'Very High',
    range: '≥ 2.75',
    color: '#0F766E',
    bg: '#F0FDFA',
    border: '#99F6E4',
    desc: 'Top 1–3 candidates typically contain the true kinase (median rank 5/372).',
  },
  {
    key: 'high',
    label: 'High',
    range: '2.25–2.75',
    color: '#0369A1',
    bg: '#F0F9FF',
    border: '#BAE6FD',
    desc: 'Strong 3D catalytic compatibility signal (median true-kinase rank 8/372).',
  },
  {
    key: 'medium',
    label: 'Medium',
    range: '1.75–2.25',
    color: '#B45309',
    bg: '#FFFBEB',
    border: '#FDE68A',
    desc: 'Moderate confidence; prioritize kinases co-expressed in the relevant compartment.',
  },
  {
    key: 'low',
    label: 'Low',
    range: '1.25–1.75',
    color: '#C2410C',
    bg: '#FFF7ED',
    border: '#FED7AA',
    desc: 'Low ensemble confidence; check for a single standout kinase (P ≥ 0.25).',
  },
  {
    key: 'very low',
    label: 'Very Low',
    range: '< 1.25',
    color: '#64748B',
    bg: '#F1F5F9',
    border: '#CBD5E1',
    desc: 'Abstain tier unless a single standout kinase exceeds P(k,s) ≥ 0.25.',
  },
];

export function getAfkTierMeta(classification) {
  const norm = String(classification || '').trim().toLowerCase();
  return AFK_TRUST_TIERS.find((t) => t.key === norm) || AFK_TRUST_TIERS[4];
}

export const KINASE_GROUP_COLORS = {
  CMGC: '#0F766E',     // deep teal
  AGC: '#1D4ED8',      // cobalt blue
  CAMK: '#B45309',     // ochre amber
  CK1: '#0E7490',      // cyan-slate
  STE: '#4338CA',      // indigo
  TKL: '#6D28D9',      // muted violet
  Atypical: '#B91C1C', // vermilion
  Other: '#475569',    // slate
  TK: '#9D174D',       // crimson
  RGC: '#047857',      // emerald
};

export function kinaseGroupColor(group) {
  return KINASE_GROUP_COLORS[group] || '#475569';
}

/* --- Scientific Color & Formatting Utilities --- */

export function scoreColor(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return '#94A3B8';
  }
  const s = Number(score);
  if (s >= 0.75) return '#B91C1C'; // very high: vermilion
  if (s >= 0.5) return '#D97706'; // high: warm amber
  if (s >= 0.25) return '#0D9488'; // mid: scientific teal
  return '#94A3B8'; // low: cool slate
}

export function scoreTierLabel(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return 'Unscored';
  const s = Number(score);
  if (s >= 0.75) return 'Very High';
  if (s >= 0.5) return 'High';
  if (s >= 0.25) return 'Moderate';
  return 'Low';
}

export function formatScore(val, digits = 3) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toFixed(digits);
}

export function formatNumber(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('en-US');
}

export function formatSci(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  if (n === 0) return '0';
  if (Math.abs(n) < 0.001) return n.toExponential(2);
  return n.toFixed(4);
}

export const CELLULAR_PROCESSES = [
  { slug: 'cell_cycle', label: 'Cell Cycle', short: 'Cell Cycle', color: '#0F766E' },
  { slug: 'signaling_pathway', label: 'Signaling Pathway', short: 'Signaling', color: '#1D4ED8' },
  { slug: 'cytoskeletal_reorganization', label: 'Cytoskeletal Reorganization', short: 'Cytoskeleton', color: '#7C3AED' },
  { slug: 'cell_adhesion', label: 'Cell Adhesion', short: 'Adhesion', color: '#B45309' },
  { slug: 'dna_repair', label: 'DNA Repair', short: 'DNA Repair', color: '#B91C1C' },
  { slug: 'autophagy', label: 'Autophagy', short: 'Autophagy', color: '#047857' },
];

export const PROCESS_MAP = Object.fromEntries(CELLULAR_PROCESSES.map((p) => [p.slug, p]));

export const SHOWCASE_BIOLOGY = {
  TP53: 'Tumor suppressor with canonical DNA-damage sites (S15, S20, S46, S392) spanning transactivation and oligomerization domains.',
  SMARCC2: 'BAF chromatin-remodeling subunit highlighted in van Gerwen et al. (2026) with divergent cell-cycle vs. signaling phosphosites.',
  KHSRP: 'RNA-binding splicing regulator featuring functionally distinct phosphosites across signaling and cytoskeletal regulation.',
  PPM1G: 'Nuclear Ser/Thr protein phosphatase with dense phosphorylation hotspots and regulated protein interactions.',
  NKAP: 'NF-κB activating and RNA-splicing factor with high-confidence cell-cycle and DNA-repair functional sites.',
  NUF2: 'NDC80 kinetochore complex component with mitotic phosphorylation sites governing spindle attachment.',
  TUBB2B: 'β-tubulin subunit with S172 phosphorylation directly destabilizing tubulin polymerization interfaces (Ogata et al. 2026).',
  CTNNB1: 'β-catenin with N-terminal degron cluster (S33, S37, T41, S45) driving Wnt signaling and cancer-associated mutations.',
};
