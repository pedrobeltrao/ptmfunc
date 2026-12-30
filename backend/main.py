"""PTMfunc FastAPI REST API server and static SPA host."""

from __future__ import annotations

import csv
import io
import re
import sqlite3
from pathlib import Path
from typing import Any, Iterator, Optional

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from .db import (
    PROJECT_ROOT,
    SafeJSONResponse,
    db_exists,
    get_read_conn,
    row_to_dict,
    rows_to_dicts,
    safe_json_loads,
)
from .external import (
    get_alphafold_cif,
    get_alphafold_meta,
    get_ebi_variants,
    get_qptm_protein,
    get_qptm_site,
)

FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"

SHOWCASE_CURATION: list[dict[str, str]] = [
    {
        "gene_name": "TP53",
        "highlight": "Master tumor suppressor; DNA damage phosphorylation (S15, T18, S20, S392) regulates MDM2 binding, tetramerization, and transcriptional activation.",
        "tag": "DNA Repair & PPI Hub",
    },
    {
        "gene_name": "SMARCC2",
        "highlight": "SWI/SNF chromatin remodeling subunit with experimentally validated regulatory phosphosites governing neuronal differentiation (Ochoa et al. 2020).",
        "tag": "Chromatin & Neurogenesis",
    },
    {
        "gene_name": "KHSRP",
        "highlight": "RNA-binding protein with functionally divergent phosphosites including T143 experimentally validated in DNA repair (van Gerwen et al. 2026).",
        "tag": "DNA Repair & RNA",
    },
    {
        "gene_name": "PPM1G",
        "highlight": "PP2C-family protein phosphatase with high-confidence predicted and validated DNA repair phosphosites (van Gerwen et al. 2026).",
        "tag": "DNA Repair & Phosphatase",
    },
    {
        "gene_name": "NKAP",
        "highlight": "NF-κB activating protein and splicing regulator with phosphorylation-dependent PPI control (e.g. DDX41) validated by AP-MS (Ogata et al. 2026).",
        "tag": "PPI Regulation",
    },
    {
        "gene_name": "NUF2",
        "highlight": "NDC80 kinetochore complex subunit with phosphorylation-dependent interaction regulation validated by AP-MS (Ogata et al. 2026).",
        "tag": "Mitosis & PPI Control",
    },
    {
        "gene_name": "TUBB2B",
        "highlight": "Beta-tubulin isoform where S172 phosphorylation blocks GTP binding and microtubule polymerization, enriched near disease variants.",
        "tag": "Cytoskeleton & Variants",
    },
    {
        "gene_name": "CTNNB1",
        "highlight": "Beta-catenin canonical Wnt signaling hub; N-terminal phosphodegron (S33, S37, T41, S45) is a mutational hotspot in cancer.",
        "tag": "Signaling & Cancer",
    },
]

SITE_QUERY_RES_RE = re.compile(r"^([A-Za-z0-9][A-Za-z0-9\-]{1,20})[_\s:.-]+([STYsty])(\d+)(?:_[A-Za-z]+)?$")
SITE_QUERY_POS_RE = re.compile(r"^([A-Za-z0-9][A-Za-z0-9\-]{1,20})[_\s:.-]+(\d+)$")

ALLOWED_EXPLORE_SORTS: dict[str, str] = {
    "functional_score": "s.functional_score",
    "position": "s.position",
    "ppi_reg_count": "s.ppi_reg_count",
    "spectral_counts": "s.spectral_counts",
    "w0_mya": "s.w0_mya",
    "nearby_pathogenic_variants": "s.nearby_pathogenic_variants",
    "kinase_count": "s.kinase_count",
    "gene_name": "p.gene_name",
}

app = FastAPI(
    title="PTMfunc API",
    description="Functional prioritization of protein post-translational modifications.",
    version="1.0.0",
    default_response_class=SafeJSONResponse,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(FileNotFoundError)
async def db_missing_handler(request: Request, exc: FileNotFoundError) -> SafeJSONResponse:
    return SafeJSONResponse(
        status_code=503,
        content={
            "detail": "PTMfunc SQLite database is not available yet. Please run scripts/build_database.py.",
            "error": str(exc),
        },
    )


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _resolve_protein_row(conn: sqlite3.Connection, identifier: str) -> Optional[dict[str, Any]]:
    """Resolve a protein by exact UniProt accession (preferred) or primary gene symbol."""
    ident = identifier.strip()
    if not ident:
        return None
    ident_up = ident.upper()
    row = conn.execute(
        "SELECT * FROM proteins WHERE uniprot = ? LIMIT 1",
        (ident_up,),
    ).fetchone()
    if row is None:
        row = conn.execute(
            """
            SELECT * FROM proteins
            WHERE gene_name = ?
            ORDER BY site_count DESC, uniprot ASC
            LIMIT 1
            """,
            (ident_up,),
        ).fetchone()
    if row is None:
        row = conn.execute(
            """
            SELECT * FROM proteins
            WHERE UPPER(gene_name) = ?
            ORDER BY site_count DESC, uniprot ASC
            LIMIT 1
            """,
            (ident_up,),
        ).fetchone()
    return row_to_dict(row)


def _format_fts_query(raw: str) -> str:
    """Safely format user text into an FTS5 prefix query."""
    tokens = re.findall(r"[A-Za-z0-9]+", raw)
    if not tokens:
        return ""
    return " ".join(f'"{t}"*' for t in tokens[:6])


def _group_features_by_pillar(features: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Group raw Ochoa 2020 features into the 4 functional pillars for the deep-dive inspector."""
    ms_keys = {
        "spectral_counts",
        "biological_samples",
        "best_localization_prob",
        "best_pep",
        "best_andromeda_score",
        "quant_top1",
        "quant_top5",
        "num_studies",
        "log10_spectral_counts",
        "log10_best_pep",
    }
    evo_keys = {
        "w0_mya",
        "w0_ancestor_name",
        "w3_mya",
        "w3_ancestor_name",
        "sift_min",
        "sift_ala",
        "sift_glu",
        "ev_epistatic",
        "ev_independent",
        "conservation",
        "phylop",
        "phastcons",
        "orthologs",
    }
    struct_keys = {
        "is_disordered",
        "is_disopred",
        "disopred_score",
        "accpro",
        "sspro",
        "is_hotspot",
        "log10_hotspot_pval_min",
        "is_interface",
        "intfc_ddg_max",
        "exp3d_ddg_max",
        "intfc_ddg_min",
        "exp3d_ddg_min",
        "domain_uniprot",
        "elm_motif",
        "relative_surface_accessibility",
        "rsa",
    }
    reg_keys = {
        "netpho_max",
        "pwm_max",
        "adj_ptms_w21",
        "pubmed_counts",
        "is_known_psp",
        "known_regulatory_psp",
        "kinase",
        "motif",
        "phosphositeplus",
    }

    grouped: dict[str, dict[str, Any]] = {
        "ms_support": {},
        "evolution": {},
        "structure": {},
        "regulation": {},
        "other": {},
    }
    for k, v in features.items():
        lk = k.lower()
        if lk in ms_keys or any(tok in lk for tok in ("spectral", "pep", "sample", "localiz", "quant", "andromeda")):
            grouped["ms_support"][k] = v
        elif lk in evo_keys or any(tok in lk for tok in ("mya", "ancestor", "sift", "ev_", "conserv", "ortholog", "phylo")):
            grouped["evolution"][k] = v
        elif lk in struct_keys or any(tok in lk for tok in ("disopred", "disorder", "accpro", "sspro", "hotspot", "intfc", "interface", "ddg", "domain", "elm", "3d", "rsa", "struct")):
            grouped["structure"][k] = v
        elif lk in reg_keys or any(tok in lk for tok in ("netpho", "pwm", "adj_ptm", "pubmed", "psp", "kinase", "motif")):
            grouped["regulation"][k] = v
        else:
            grouped["other"][k] = v
    return grouped


# ---------------------------------------------------------------------------
# Health endpoint
# ---------------------------------------------------------------------------


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "db_ready": db_exists()}


# ---------------------------------------------------------------------------
# 1. GET /api/stats
# ---------------------------------------------------------------------------


@app.get("/api/stats")
async def get_stats() -> dict[str, Any]:
    with get_read_conn() as conn:
        totals = {
            "total_sites": conn.execute("SELECT COUNT(*) FROM ptm_sites").fetchone()[0],
            "total_proteins": conn.execute("SELECT COUNT(*) FROM proteins WHERE site_count > 0").fetchone()[0],
            "high_score_sites": conn.execute(
                "SELECT COUNT(*) FROM ptm_sites WHERE functional_score >= 0.5"
            ).fetchone()[0],
            "known_psp_sites": conn.execute(
                "SELECT COUNT(*) FROM ptm_sites WHERE is_known_psp = 1"
            ).fetchone()[0],
            "hotspot_sites": conn.execute(
                "SELECT COUNT(*) FROM ptm_sites WHERE is_hotspot = 1"
            ).fetchone()[0],
            "interface_sites": conn.execute(
                "SELECT COUNT(*) FROM ptm_sites WHERE is_interface = 1"
            ).fetchone()[0],
            "cell_func_predictions": conn.execute(
                "SELECT COUNT(*) FROM cellular_function_predictions WHERE prediction_score IS NOT NULL"
            ).fetchone()[0],
            "hc_cell_func_sites": conn.execute(
                "SELECT COUNT(*) FROM ptm_sites WHERE has_hc_cell_func = 1"
            ).fetchone()[0],
            "ppi_regulations": conn.execute("SELECT COUNT(*) FROM ppi_regulations").fetchone()[0],
            "ppi_regulated_sites": conn.execute(
                "SELECT COUNT(DISTINCT site_id) FROM ppi_regulations"
            ).fetchone()[0],
            "disease_variants": conn.execute("SELECT COUNT(*) FROM disease_variants").fetchone()[0],
            "pathogenic_variants": conn.execute(
                "SELECT COUNT(*) FROM disease_variants WHERE clinical_significance = 'LP/P'"
            ).fetchone()[0],
            "kinase_substrate_links": conn.execute("SELECT COUNT(*) FROM kinase_substrates").fetchone()[0],
            "ptmsigdb_signatures": conn.execute("SELECT COUNT(*) FROM ptmsigdb_signatures").fetchone()[0],
        }

        species = rows_to_dicts(
            conn.execute(
                "SELECT * FROM species ORDER BY is_active DESC, species_id ASC"
            ).fetchall()
        )
        ptm_types = rows_to_dicts(
            conn.execute(
                "SELECT * FROM ptm_types ORDER BY is_active DESC, ptm_type_id ASC"
            ).fetchall()
        )
        cellular_processes = rows_to_dicts(
            conn.execute(
                """
                SELECT
                    process_slug,
                    process_label,
                    COUNT(CASE WHEN prediction_score IS NOT NULL THEN 1 END) AS total_scored,
                    SUM(CASE WHEN is_high_confidence = 1 THEN 1 ELSE 0 END) AS high_confidence_count,
                    SUM(CASE WHEN is_psp_known = 1 THEN 1 ELSE 0 END) AS psp_known_count
                FROM cellular_function_predictions
                GROUP BY process_slug, process_label
                ORDER BY high_confidence_count DESC
                """
            ).fetchall()
        )

        showcase_proteins: list[dict[str, Any]] = []
        for item in SHOWCASE_CURATION:
            gene = item["gene_name"]
            row = conn.execute(
                """
                SELECT
                    uniprot, gene_name, entry_name, protein_name, length,
                    site_count, high_score_site_count, max_functional_score,
                    cell_func_site_count, ppi_reg_count, variant_near_site_count
                FROM proteins
                WHERE UPPER(gene_name) = UPPER(?)
                ORDER BY site_count DESC
                LIMIT 1
                """,
                (gene,),
            ).fetchone()
            if row:
                pdict = row_to_dict(row) or {}
                top_site = conn.execute(
                    """
                    SELECT site_id, site_key, residue, position, functional_score
                    FROM ptm_sites
                    WHERE uniprot = ?
                    ORDER BY functional_score DESC NULLS LAST, position ASC
                    LIMIT 1
                    """,
                    (pdict["uniprot"],),
                ).fetchone()
                pdict["top_site"] = row_to_dict(top_site)
                pdict["highlight"] = item["highlight"]
                pdict["tag"] = item["tag"]
                showcase_proteins.append(pdict)

    return {
        "totals": totals,
        "species": species,
        "ptm_types": ptm_types,
        "cellular_processes": cellular_processes,
        "showcase_proteins": showcase_proteins,
    }


# ---------------------------------------------------------------------------
# 2. GET /api/search
# ---------------------------------------------------------------------------


@app.get("/api/search")
async def search(
    q: str = Query(..., min_length=1, max_length=120),
    species_id: Optional[int] = Query(9606),
    limit: int = Query(15, ge=1, le=50),
) -> dict[str, Any]:
    raw_q = q.strip()
    if not raw_q:
        return {"query": raw_q, "proteins": [], "sites": []}

    protein_query = raw_q
    sites: list[dict[str, Any]] = []

    with get_read_conn() as conn:
        # Check if query looks like a site (e.g., "TP53 S15", "P04637_S15", "TP53 15")
        m_res = SITE_QUERY_RES_RE.match(raw_q)
        m_pos = None if m_res else SITE_QUERY_POS_RE.match(raw_q)

        if m_res or m_pos:
            if m_res:
                prot_tok, res_tok, pos_str = m_res.group(1), m_res.group(2).upper(), m_res.group(3)
            else:
                prot_tok, res_tok, pos_str = m_pos.group(1), None, m_pos.group(2)
            pos_int = int(pos_str)
            protein_query = prot_tok

            prot_up = prot_tok.upper()
            matched_prots = conn.execute(
                """
                SELECT uniprot FROM proteins
                WHERE uniprot = ? OR gene_name = ?
                """,
                (prot_up, prot_up),
            ).fetchall()
            uniprots = [r[0] for r in matched_prots]

            if uniprots:
                ph = ",".join("?" for _ in uniprots)
                sql = f"""
                    SELECT
                        s.site_id, s.site_key, s.uniprot, s.position, s.residue,
                        s.ptm_type_id, s.functional_score, s.is_known_psp,
                        s.is_hotspot, s.is_interface, s.has_hc_cell_func,
                        s.hc_cell_funcs, s.ppi_reg_count, s.nearby_pathogenic_variants,
                        p.gene_name, p.protein_name
                    FROM ptm_sites s
                    JOIN proteins p ON s.uniprot = p.uniprot
                    WHERE s.uniprot IN ({ph})
                      AND s.position = ?
                """
                params: list[Any] = [*uniprots, pos_int]
                if res_tok:
                    sql += " AND s.residue = ?"
                    params.append(res_tok)
                if species_id is not None:
                    sql += " AND s.species_id = ?"
                    params.append(species_id)
                sql += " ORDER BY s.functional_score DESC NULLS LAST LIMIT ?"
                params.append(limit)
                sites = rows_to_dicts(conn.execute(sql, params).fetchall())

        # Search proteins: 1) exact uniprot/gene_name, 2) prefix match, 3) FTS5
        seen_uniprots: set[str] = set()
        proteins: list[dict[str, Any]] = []

        def _append_rows(rows: list[sqlite3.Row]) -> None:
            for r in rows:
                d = row_to_dict(r)
                if d and d["uniprot"] not in seen_uniprots:
                    seen_uniprots.add(d["uniprot"])
                    proteins.append(d)
                    if len(proteins) >= limit:
                        break

        sp_clause = "AND species_id = ?" if species_id is not None else ""
        sp_params: list[Any] = [species_id] if species_id is not None else []
        pq_up = protein_query.upper()

        # 1) Exact match (indexed)
        exact_rows = conn.execute(
            f"""
            SELECT
                uniprot, gene_name, entry_name, protein_name, species_id, length,
                site_count, high_score_site_count, max_functional_score,
                cell_func_site_count, ppi_reg_count, variant_near_site_count
            FROM proteins
            WHERE (uniprot = ? OR gene_name = ?) {sp_clause}
            ORDER BY site_count DESC, uniprot ASC
            LIMIT ?
            """,
            [pq_up, pq_up, *sp_params, limit],
        ).fetchall()
        _append_rows(exact_rows)

        # 2) Prefix match on gene_name or uniprot
        if len(proteins) < limit:
            prefix = f"{protein_query.upper()}%"
            prefix_rows = conn.execute(
                f"""
                SELECT
                    uniprot, gene_name, entry_name, protein_name, species_id, length,
                    site_count, high_score_site_count, max_functional_score,
                    cell_func_site_count, ppi_reg_count, variant_near_site_count
                FROM proteins
                WHERE (UPPER(gene_name) LIKE ? OR UPPER(uniprot) LIKE ?) {sp_clause}
                ORDER BY
                    CASE WHEN UPPER(gene_name) LIKE ? THEN 0 ELSE 1 END,
                    LENGTH(gene_name) ASC,
                    site_count DESC
                LIMIT ?
                """,
                [prefix, prefix, *sp_params, prefix, limit * 2],
            ).fetchall()
            _append_rows(prefix_rows)

        # 3) FTS5 full-text prefix match
        if len(proteins) < limit:
            fts_q = _format_fts_query(protein_query)
            if fts_q:
                try:
                    fts_rows = conn.execute(
                        f"""
                        SELECT
                            p.uniprot, p.gene_name, p.entry_name, p.protein_name,
                            p.species_id, p.length, p.site_count, p.high_score_site_count,
                            p.max_functional_score, p.cell_func_site_count,
                            p.ppi_reg_count, p.variant_near_site_count
                        FROM proteins_fts f
                        JOIN proteins p ON p.rowid = f.rowid
                        WHERE proteins_fts MATCH ?
                        {"AND p.species_id = ?" if species_id is not None else ""}
                        ORDER BY bm25(proteins_fts), p.site_count DESC
                        LIMIT ?
                        """,
                        [fts_q, *sp_params, limit * 2],
                    ).fetchall()
                    _append_rows(fts_rows)
                except sqlite3.OperationalError:
                    pass

    return {
        "query": raw_q,
        "proteins": proteins[:limit],
        "sites": sites[:limit],
    }


# ---------------------------------------------------------------------------
# 3. GET /api/protein/{uniprot}
# ---------------------------------------------------------------------------


@app.get("/api/protein/{uniprot}")
async def get_protein(uniprot: str) -> dict[str, Any]:
    with get_read_conn() as conn:
        protein = _resolve_protein_row(conn, uniprot)
        if protein is None:
            raise HTTPException(status_code=404, detail=f"Protein '{uniprot}' not found")

        acc = protein["uniprot"]
        protein["domains"] = safe_json_loads(protein.get("domains_json"), default=[]) or []

        # Fetch all related tables for this protein
        raw_sites = rows_to_dicts(
            conn.execute(
                """
                SELECT
                    site_id, site_key, uniprot, species_id, ptm_type_id,
                    position, residue, surrounding_seq, functional_score, is_known_psp,
                    spectral_counts, biological_samples, best_localization_prob, best_pep,
                    is_disordered, disopred_score, accpro, sspro,
                    is_hotspot, log10_hotspot_pval_min, is_interface,
                    intfc_ddg_max, exp3d_ddg_max,
                    w0_mya, w0_ancestor_name, w3_mya, w3_ancestor_name,
                    sift_min, ev_epistatic, netpho_max, pwm_max,
                    adj_ptms_w21, pubmed_counts, domain_uniprot, elm_motif,
                    pillar_ms, pillar_evolution, pillar_structure, pillar_regulation,
                    has_cell_func, has_hc_cell_func, hc_cell_funcs,
                    ppi_reg_count, has_interface_ppi, kinase_count,
                    nearby_pathogenic_variants
                FROM ptm_sites
                WHERE uniprot = ?
                ORDER BY position ASC, residue ASC
                """,
                (acc,),
            ).fetchall()
        )

        cell_funcs = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM cellular_function_predictions
                WHERE uniprot = ?
                ORDER BY position ASC, process_slug ASC
                """,
                (acc,),
            ).fetchall()
        )

        ppi_regs = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM ppi_regulations
                WHERE uniprot_x = ?
                ORDER BY fdr ASC, ABS(beta) DESC
                """,
                (acc,),
            ).fetchall()
        )

        partner_in_ppi = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM ppi_regulations
                WHERE uniprot_y = ?
                ORDER BY fdr ASC, ABS(beta) DESC
                """,
                (acc,),
            ).fetchall()
        )

        variants = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM disease_variants
                WHERE uniprot = ?
                ORDER BY
                    CASE clinical_significance WHEN 'LP/P' THEN 0 WHEN 'US' THEN 1 ELSE 2 END,
                    ABS(COALESCE(distance_to_site, 999)) ASC,
                    position ASC
                """,
                (acc,),
            ).fetchall()
        )

        kinases = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM kinase_substrates
                WHERE substrate_uniprot = ?
                ORDER BY position ASC, COALESCE(curation_effort, 0) DESC, enzyme_gene ASC
                """,
                (acc,),
            ).fetchall()
        )

        signatures = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM ptmsigdb_signatures
                WHERE uniprot = ?
                ORDER BY position ASC, category ASC, signature_name ASC
                """,
                (acc,),
            ).fetchall()
        )

    # Index per-site enrichments in Python (fast, single pass)
    cf_by_site: dict[str, list[dict[str, Any]]] = {}
    for cf in cell_funcs:
        cf_by_site.setdefault(cf["site_id"], []).append(cf)

    ppi_by_site: dict[str, list[dict[str, Any]]] = {}
    for ppi in ppi_regs:
        ppi_by_site.setdefault(ppi["site_id"], []).append(
            {
                "gene_y": ppi["gene_y"],
                "uniprot_y": ppi["uniprot_y"],
                "beta": ppi["beta"],
                "fdr": ppi["fdr"],
                "pdockq": ppi["pdockq"],
                "is_interface_psite": ppi["is_interface_psite"],
            }
        )

    kinases_by_site: dict[str, list[str]] = {}
    for ks in kinases:
        lst = kinases_by_site.setdefault(ks["site_id"], [])
        if ks["enzyme_gene"] and ks["enzyme_gene"] not in lst:
            lst.append(ks["enzyme_gene"])

    var_count_by_site: dict[str, int] = {}
    for v in variants:
        sid = v.get("nearest_site_id")
        if sid:
            var_count_by_site[sid] = var_count_by_site.get(sid, 0) + 1

    sig_count_by_site: dict[str, int] = {}
    for sg in signatures:
        sid = sg.get("site_id")
        if sid:
            sig_count_by_site[sid] = sig_count_by_site.get(sid, 0) + 1

    enriched_sites: list[dict[str, Any]] = []
    for s in raw_sites:
        sid = s["site_id"]
        site_ppis = ppi_by_site.get(sid, [])
        s["cellular_functions"] = cf_by_site.get(sid, [])
        s["ppi_count"] = len(site_ppis) if site_ppis else (s.get("ppi_reg_count") or 0)
        s["ppi_partners"] = site_ppis
        s["kinases"] = kinases_by_site.get(sid, [])
        s["nearby_variants"] = var_count_by_site.get(sid, 0)
        s["signatures_count"] = sig_count_by_site.get(sid, 0)
        s["pillars"] = {
            "ms": s.get("pillar_ms"),
            "evolution": s.get("pillar_evolution"),
            "structure": s.get("pillar_structure"),
            "regulation": s.get("pillar_regulation"),
        }
        enriched_sites.append(s)

    return {
        "protein": protein,
        "sites": enriched_sites,
        "cellular_functions": cell_funcs,
        "ppi_regulations": ppi_regs,
        "partner_in_ppi": partner_in_ppi,
        "variants": variants,
        "kinases": kinases,
        "signatures": signatures,
    }


# ---------------------------------------------------------------------------
# 4. GET /api/site/{site_id}
# ---------------------------------------------------------------------------


@app.get("/api/site/{site_id}")
async def get_site(site_id: str) -> dict[str, Any]:
    with get_read_conn() as conn:
        row = conn.execute(
            "SELECT * FROM ptm_sites WHERE site_id = ? OR site_key = ? LIMIT 1",
            (site_id, site_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"Site '{site_id}' not found")

        site = row_to_dict(row) or {}
        sid = site["site_id"]
        uniprot = site["uniprot"]

        raw_features = safe_json_loads(site.pop("features_json", None), default={}) or {}
        features_by_pillar = _group_features_by_pillar(raw_features)

        site["pillars"] = {
            "ms": site.get("pillar_ms"),
            "evolution": site.get("pillar_evolution"),
            "structure": site.get("pillar_structure"),
            "regulation": site.get("pillar_regulation"),
        }

        protein = row_to_dict(
            conn.execute(
                """
                SELECT uniprot, species_id, entry_name, gene_name, protein_name, length,
                       subcellular_location
                FROM proteins
                WHERE uniprot = ?
                """,
                (uniprot,),
            ).fetchone()
        )

        cellular_functions = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM cellular_function_predictions
                WHERE site_id = ?
                ORDER BY prediction_score DESC NULLS LAST, process_slug ASC
                """,
                (sid,),
            ).fetchall()
        )

        ppi_regulations = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM ppi_regulations
                WHERE site_id = ?
                ORDER BY fdr ASC, ABS(beta) DESC
                """,
                (sid,),
            ).fetchall()
        )

        kinases = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM kinase_substrates
                WHERE site_id = ?
                ORDER BY COALESCE(curation_effort, 0) DESC, enzyme_gene ASC
                """,
                (sid,),
            ).fetchall()
        )

        signatures = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM ptmsigdb_signatures
                WHERE site_id = ?
                ORDER BY category ASC, signature_name ASC
                """,
                (sid,),
            ).fetchall()
        )

        variants = rows_to_dicts(
            conn.execute(
                """
                SELECT * FROM disease_variants
                WHERE nearest_site_id = ?
                ORDER BY ABS(COALESCE(distance_to_site, 999)) ASC, position ASC
                """,
                (sid,),
            ).fetchall()
        )

    return {
        "site": site,
        "protein": protein,
        "features": raw_features,
        "features_by_pillar": features_by_pillar,
        "cellular_functions": cellular_functions,
        "ppi_regulations": ppi_regulations,
        "kinases": kinases,
        "signatures": signatures,
        "variants": variants,
    }


# ---------------------------------------------------------------------------
# 5. GET /api/explore
# ---------------------------------------------------------------------------


@app.get("/api/explore")
async def explore_sites(
    species_id: Optional[int] = Query(9606),
    ptm_type_id: Optional[str] = Query("phosphorylation"),
    q: Optional[str] = Query(None),
    min_score: Optional[float] = Query(None, ge=0.0, le=1.0),
    max_score: Optional[float] = Query(None, ge=0.0, le=1.0),
    residue: Optional[str] = Query(None),
    process: Optional[str] = Query(None),
    hc_only: bool = Query(False),
    has_ppi: bool = Query(False),
    ppi_direction: Optional[str] = Query(None),
    hotspot_only: bool = Query(False),
    interface_only: bool = Query(False),
    has_variant: bool = Query(False),
    psp_only: bool = Query(False),
    sort_by: str = Query("functional_score"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    format: str = Query("json"),
) -> Any:
    where_clauses: list[str] = []
    params: list[Any] = []

    if species_id is not None:
        where_clauses.append("s.species_id = ?")
        params.append(species_id)

    if ptm_type_id:
        where_clauses.append("s.ptm_type_id = ?")
        params.append(ptm_type_id)

    if q and q.strip():
        q_clean = q.strip()
        like_pat = f"%{q_clean}%"
        where_clauses.append(
            "(p.gene_name LIKE ? OR s.uniprot LIKE ? OR s.site_key LIKE ? OR p.protein_name LIKE ?)"
        )
        params.extend([like_pat, like_pat, like_pat, like_pat])

    if min_score is not None:
        where_clauses.append("s.functional_score >= ?")
        params.append(min_score)

    if max_score is not None:
        where_clauses.append("s.functional_score <= ?")
        params.append(max_score)

    if residue and residue.strip():
        res_list = [r.strip().upper() for r in residue.split(",") if r.strip()]
        if res_list:
            placeholders = ",".join("?" for _ in res_list)
            where_clauses.append(f"s.residue IN ({placeholders})")
            params.extend(res_list)

    if process and process.strip():
        proc_slug = process.strip().lower()
        if hc_only:
            where_clauses.append(
                """
                EXISTS (
                    SELECT 1 FROM cellular_function_predictions cfp
                    WHERE cfp.site_id = s.site_id
                      AND cfp.process_slug = ?
                      AND cfp.is_high_confidence = 1
                )
                """
            )
        else:
            where_clauses.append(
                """
                EXISTS (
                    SELECT 1 FROM cellular_function_predictions cfp
                    WHERE cfp.site_id = s.site_id
                      AND cfp.process_slug = ?
                      AND cfp.prediction_score IS NOT NULL
                )
                """
            )
        params.append(proc_slug)
    elif hc_only:
        where_clauses.append("s.has_hc_cell_func = 1")

    if has_ppi:
        where_clauses.append("s.ppi_reg_count > 0")

    if ppi_direction:
        pdir = ppi_direction.strip().lower()
        if pdir == "stabilizing":
            where_clauses.append(
                "EXISTS (SELECT 1 FROM ppi_regulations pr WHERE pr.site_id = s.site_id AND pr.beta > 0)"
            )
        elif pdir == "destabilizing":
            where_clauses.append(
                "EXISTS (SELECT 1 FROM ppi_regulations pr WHERE pr.site_id = s.site_id AND pr.beta < 0)"
            )

    if hotspot_only:
        where_clauses.append("s.is_hotspot = 1")

    if interface_only:
        where_clauses.append("s.is_interface = 1")

    if has_variant:
        where_clauses.append("s.nearby_pathogenic_variants > 0")

    if psp_only:
        where_clauses.append("s.is_known_psp = 1")

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

    sort_col = ALLOWED_EXPLORE_SORTS.get(sort_by, "s.functional_score")
    direction = "ASC" if sort_dir.strip().lower() == "asc" else "DESC"
    order_sql = f"ORDER BY {sort_col} {direction} NULLS LAST, s.uniprot ASC, s.position ASC"

    select_cols = """
        s.site_id, s.site_key, s.uniprot, p.gene_name, p.protein_name,
        s.species_id, s.ptm_type_id, s.position, s.residue, s.surrounding_seq,
        s.functional_score, s.is_known_psp,
        s.spectral_counts, s.biological_samples, s.w0_mya, s.w0_ancestor_name,
        s.is_disordered, s.is_hotspot, s.is_interface,
        s.pillar_ms, s.pillar_evolution, s.pillar_structure, s.pillar_regulation,
        s.has_cell_func, s.has_hc_cell_func, s.hc_cell_funcs,
        s.ppi_reg_count, s.has_interface_ppi, s.kinase_count,
        s.nearby_pathogenic_variants, s.domain_uniprot
    """

    if format.strip().lower() == "csv":
        csv_limit = 50000
        csv_sql = f"""
            SELECT {select_cols}
            FROM ptm_sites s
            JOIN proteins p ON s.uniprot = p.uniprot
            {where_sql}
            {order_sql}
            LIMIT {csv_limit}
        """

        def _csv_stream() -> Iterator[str]:
            headers = [
                "site_id",
                "site_key",
                "uniprot",
                "gene_name",
                "protein_name",
                "position",
                "residue",
                "surrounding_seq",
                "functional_score",
                "is_known_psp",
                "spectral_counts",
                "w0_mya",
                "is_hotspot",
                "is_interface",
                "hc_cell_funcs",
                "ppi_reg_count",
                "kinase_count",
                "nearby_pathogenic_variants",
                "domain_uniprot",
            ]
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(headers)
            yield buf.getvalue()
            buf.seek(0)
            buf.truncate(0)

            with get_read_conn() as conn:
                cursor = conn.execute(csv_sql, params)
                while True:
                    batch = cursor.fetchmany(1000)
                    if not batch:
                        break
                    for r in batch:
                        d = row_to_dict(r) or {}
                        writer.writerow([d.get(h, "") for h in headers])
                    yield buf.getvalue()
                    buf.seek(0)
                    buf.truncate(0)

        return StreamingResponse(
            _csv_stream(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="ptmfunc_explore.csv"'},
        )

    offset = (page - 1) * page_size
    with get_read_conn() as conn:
        total = conn.execute(
            f"""
            SELECT COUNT(*)
            FROM ptm_sites s
            JOIN proteins p ON s.uniprot = p.uniprot
            {where_sql}
            """,
            params,
        ).fetchone()[0]

        items = rows_to_dicts(
            conn.execute(
                f"""
                SELECT {select_cols}
                FROM ptm_sites s
                JOIN proteins p ON s.uniprot = p.uniprot
                {where_sql}
                {order_sql}
                LIMIT ? OFFSET ?
                """,
                [*params, page_size, offset],
            ).fetchall()
        )

    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 1
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": items,
    }


# ---------------------------------------------------------------------------
# 6. POST /api/batch
# ---------------------------------------------------------------------------


class BatchRequest(BaseModel):
    queries: Optional[list[str]] = None
    text: Optional[str] = None
    species_id: Optional[int] = 9606


@app.post("/api/batch")
async def batch_lookup(payload: BatchRequest) -> dict[str, Any]:
    raw_queries: list[str] = []
    if payload.queries:
        raw_queries.extend(payload.queries)
    if payload.text:
        for line in re.split(r"[\r\n,;]+", payload.text):
            if line.strip():
                raw_queries.append(line.strip())

    # Deduplicate while preserving order, cap at 500 queries
    cleaned_queries: list[str] = []
    seen_q: set[str] = set()
    for q in raw_queries:
        qs = q.strip()
        if qs and qs not in seen_q:
            seen_q.add(qs)
            cleaned_queries.append(qs)
            if len(cleaned_queries) >= 500:
                break

    results: list[dict[str, Any]] = []
    unmatched: list[str] = []

    base_select = """
        SELECT
            s.site_id, s.site_key, s.uniprot, p.gene_name, p.protein_name,
            s.species_id, s.ptm_type_id, s.position, s.residue, s.surrounding_seq,
            s.functional_score, s.is_known_psp,
            s.spectral_counts, s.w0_mya, s.w0_ancestor_name,
            s.is_disordered, s.is_hotspot, s.is_interface,
            s.pillar_ms, s.pillar_evolution, s.pillar_structure, s.pillar_regulation,
            s.has_cell_func, s.has_hc_cell_func, s.hc_cell_funcs,
            s.ppi_reg_count, s.has_interface_ppi, s.kinase_count,
            s.nearby_pathogenic_variants, s.domain_uniprot
        FROM ptm_sites s
        JOIN proteins p ON s.uniprot = p.uniprot
    """

    with get_read_conn() as conn:
        for q in cleaned_queries:
            matched_rows: list[dict[str, Any]] = []
            q_up = q.upper()

            # 1) Direct indexed site_id or site_key match
            direct = rows_to_dicts(
                conn.execute(
                    f"{base_select} WHERE s.site_key = ? OR s.site_id = ?",
                    (q_up, q),
                ).fetchall()
            )
            if direct:
                matched_rows = direct
            else:
                # 2) Parse GENE/UNIPROT + RES+POS or POS
                m_res = SITE_QUERY_RES_RE.match(q)
                m_pos = None if m_res else SITE_QUERY_POS_RE.match(q)
                if m_res or m_pos:
                    if m_res:
                        prot_tok, res_tok, pos_int = m_res.group(1), m_res.group(2).upper(), int(m_res.group(3))
                    else:
                        prot_tok, res_tok, pos_int = m_pos.group(1), None, int(m_pos.group(2))

                    prot = _resolve_protein_row(conn, prot_tok)
                    if prot is not None:
                        sql = f"""
                            {base_select}
                            WHERE s.uniprot = ?
                              AND s.position = ?
                        """
                        qparams: list[Any] = [prot["uniprot"], pos_int]
                        if res_tok:
                            sql += " AND s.residue = ?"
                            qparams.append(res_tok)
                        if payload.species_id is not None:
                            sql += " AND s.species_id = ?"
                            qparams.append(payload.species_id)
                        sql += " ORDER BY s.functional_score DESC NULLS LAST"
                        matched_rows = rows_to_dicts(conn.execute(sql, qparams).fetchall())
                else:
                    # 3) Protein-level lookup (UniProt or Gene symbol)
                    prot = _resolve_protein_row(conn, q)
                    if prot is not None:
                        matched_rows = rows_to_dicts(
                            conn.execute(
                                f"""
                                {base_select}
                                WHERE s.uniprot = ?
                                ORDER BY s.functional_score DESC NULLS LAST, s.position ASC
                                """,
                                (prot["uniprot"],),
                            ).fetchall()
                        )

            if matched_rows:
                for row in matched_rows:
                    row["query"] = q
                    results.append(row)
            else:
                unmatched.append(q)

    return {
        "total_queries": len(cleaned_queries),
        "matched_count": len(results),
        "unmatched_count": len(unmatched),
        "results": results,
        "unmatched": unmatched,
    }


# ---------------------------------------------------------------------------
# 7 & 8. AlphaFold DB v6 Meta & CIF Proxies
# ---------------------------------------------------------------------------


@app.get("/api/alphafold/{uniprot}/meta")
async def alphafold_meta(uniprot: str) -> dict[str, Any]:
    try:
        return await get_alphafold_meta(uniprot)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/alphafold/{uniprot}/cif")
async def alphafold_cif(uniprot: str) -> FileResponse:
    try:
        cif_path = await get_alphafold_cif(uniprot)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if cif_path is None or not cif_path.exists():
        raise HTTPException(
            status_code=404,
            detail=f"AlphaFold v6 mmCIF structure not available for '{uniprot}'",
        )
    return FileResponse(
        path=str(cif_path),
        media_type="text/plain; charset=utf-8",
        filename=cif_path.name,
    )


# ---------------------------------------------------------------------------
# 9 & 10. qPTM 3.0 Regulation Proxies
# ---------------------------------------------------------------------------


@app.get("/api/regulation/protein/{uniprot}")
async def regulation_protein(uniprot: str) -> dict[str, Any]:
    acc = uniprot.strip().upper()
    local_sigs: list[dict[str, Any]] = []
    if db_exists():
        try:
            with get_read_conn() as conn:
                prot = _resolve_protein_row(conn, uniprot)
                if prot is not None:
                    acc = prot["uniprot"]
                local_sigs = rows_to_dicts(
                    conn.execute(
                        """
                        SELECT * FROM ptmsigdb_signatures
                        WHERE uniprot = ?
                        ORDER BY position ASC, category ASC, signature_name ASC
                        """,
                        (acc,),
                    ).fetchall()
                )
        except sqlite3.Error:
            pass

    try:
        return await get_qptm_protein(acc, local_signatures=local_sigs)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/regulation/site/{uniprot}/{position}")
async def regulation_site(uniprot: str, position: int) -> dict[str, Any]:
    if position <= 0:
        raise HTTPException(status_code=400, detail="Position must be a positive integer")
    acc = uniprot.strip().upper()
    if db_exists():
        try:
            with get_read_conn() as conn:
                prot = _resolve_protein_row(conn, uniprot)
                if prot is not None:
                    acc = prot["uniprot"]
        except sqlite3.Error:
            pass
    try:
        return await get_qptm_site(acc, position)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# 11. EBI Proteins Variation Live Proxy
# ---------------------------------------------------------------------------


@app.get("/api/variants/live/{uniprot}")
async def variants_live(uniprot: str) -> dict[str, Any]:
    acc = uniprot.strip().upper()
    phospho_sites: list[dict[str, Any]] = []
    if db_exists():
        try:
            with get_read_conn() as conn:
                prot = _resolve_protein_row(conn, uniprot)
                if prot is not None:
                    acc = prot["uniprot"]
                phospho_sites = rows_to_dicts(
                    conn.execute(
                        """
                        SELECT site_id, site_key, position, residue
                        FROM ptm_sites
                        WHERE uniprot = ?
                        ORDER BY position ASC
                        """,
                        (acc,),
                    ).fetchall()
                )
        except sqlite3.Error:
            pass

    try:
        return await get_ebi_variants(acc, phospho_sites=phospho_sites, window=7)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# Static SPA Hosting (frontend/dist)
# ---------------------------------------------------------------------------


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str) -> Any:
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="API endpoint not found")

    if not FRONTEND_DIST.exists():
        return SafeJSONResponse(
            status_code=200,
            content={
                "message": "PTMfunc API is running. Build frontend/dist to serve the web UI.",
                "docs": "/docs",
            },
        )

    # Serve exact static file if it exists inside FRONTEND_DIST
    if full_path:
        candidate = (FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST.resolve())
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found")
        if candidate.is_file():
            return FileResponse(str(candidate))

    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))

    raise HTTPException(status_code=404, detail="Frontend index.html not found")
