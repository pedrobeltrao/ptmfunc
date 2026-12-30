#!/usr/bin/env python3
"""Export PTMfunc SQLite database into compact static JSON files for GitHub Pages.

Outputs under frontend/public/data/:
  - stats.json
  - search_index.json
  - explore_index.json
  - proteins/{00..ff}.json (256 MD5-sharded protein buckets)
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from backend.db import safe_json_loads, sanitize_value
from backend.main import SHOWCASE_CURATION

DB_PATH = PROJECT_ROOT / "data" / "ptmfunc.db"
OUT_DIR = PROJECT_ROOT / "frontend" / "public" / "data"
PROTEINS_DIR = OUT_DIR / "proteins"

SEARCH_FIELDS = [
    "uniprot",
    "gene_name",
    "gene_synonyms",
    "entry_name",
    "protein_name",
    "site_count",
    "max_functional_score",
    "cell_func_site_count",
    "ppi_reg_count",
    "variant_near_site_count",
    "known_substrate_count",
]

EXPLORE_FIELDS = [
    "site_id",
    "site_key",
    "uniprot",
    "gene_name",
    "position",
    "residue",
    "functional_score",
    "is_known_psp",
    "is_hotspot",
    "is_interface",
    "has_cell_func",
    "has_hc_cell_func",
    "hc_cell_funcs",
    "ppi_reg_count",
    "has_interface_ppi",
    "kinase_count",
    "nearby_pathogenic_variants",
    "spectral_counts",
    "w0_mya",
    "pillar_ms",
    "pillar_evolution",
    "pillar_structure",
    "pillar_regulation",
    "ppi_dir_flags",
]

SITE_SCALAR_COLS = [
    "site_id",
    "uniprot",
    "position",
    "residue",
    "surrounding_seq",
    "functional_score",
    "is_known_psp",
    "spectral_counts",
    "biological_samples",
    "is_disordered",
    "accpro",
    "sspro",
    "is_hotspot",
    "is_interface",
    "w0_mya",
    "w0_ancestor_name",
    "sift_min",
    "netpho_max",
    "adj_ptms_w21",
    "pubmed_counts",
    "domain_uniprot",
    "elm_motif",
    "pillar_ms",
    "pillar_evolution",
    "pillar_structure",
    "pillar_regulation",
    "has_cell_func",
    "has_hc_cell_func",
    "hc_cell_funcs",
    "ppi_reg_count",
    "kinase_count",
    "nearby_pathogenic_variants",
]

SITE_FLOAT_4_COLS = {"functional_score"}

SITE_FLOAT_2_COLS = {
    "sift_min",
    "netpho_max",
    "pillar_ms",
    "pillar_evolution",
    "pillar_structure",
    "pillar_regulation",
}

SITE_INT_ROUND_COLS = {"w0_mya"}

SITE_OMIT_ZERO_COLS = {
    "is_known_psp",
    "is_hotspot",
    "is_interface",
    "has_cell_func",
    "has_hc_cell_func",
    "ppi_reg_count",
    "kinase_count",
    "nearby_pathogenic_variants",
}


def round_opt(val: Any, digits: int) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, digits)


def sigfig_opt(val: Any, digits: int = 4) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    if f == 0.0:
        return 0.0
    return float(f"{f:.{digits}g}")


def int_or_zero(val: Any) -> int:
    if val is None:
        return 0
    return int(val)


def str_or_empty(val: Any) -> str:
    if val is None:
        return ""
    return str(val)


def md5_bucket(uniprot: str) -> str:
    return hashlib.md5(uniprot.encode("utf-8")).hexdigest()[:2]


def write_json(path: Path, payload: Any) -> int:
    cleaned = sanitize_value(payload)
    encoded = json.dumps(
        cleaned,
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    path.write_bytes(encoded)
    return len(encoded)


def compact_dict(d: dict[str, Any], keep_none_keys: set[str] | None = None) -> dict[str, Any]:
    keep = keep_none_keys or set()
    return {k: v for k, v in d.items() if v is not None or k in keep}


def export_stats(conn: sqlite3.Connection) -> dict[str, Any]:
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
        "permissive_kinase_links": conn.execute(
            "SELECT COUNT(*) FROM kinase_substrates WHERE license_tier = 'permissive'"
        ).fetchone()[0],
        "enzymes_with_substrates": conn.execute(
            "SELECT COUNT(DISTINCT enzyme_uniprot) FROM kinase_substrates WHERE enzyme_uniprot IS NOT NULL"
        ).fetchone()[0],
        "ptmsigdb_signatures": conn.execute("SELECT COUNT(*) FROM ptmsigdb_signatures").fetchone()[0],
    }

    species = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM species ORDER BY is_active DESC, species_id ASC"
        ).fetchall()
    ]
    ptm_types = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM ptm_types ORDER BY is_active DESC, ptm_type_id ASC"
        ).fetchall()
    ]
    cellular_processes = [
        dict(r)
        for r in conn.execute(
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
    ]

    showcase_proteins: list[dict[str, Any]] = []
    for item in SHOWCASE_CURATION:
        gene = item["gene_name"]
        row = conn.execute(
            """
            SELECT
                uniprot, gene_name, entry_name, protein_name, length,
                site_count, high_score_site_count, max_functional_score,
                cell_func_site_count, ppi_reg_count, variant_near_site_count,
                known_substrate_count
            FROM proteins
            WHERE UPPER(gene_name) = UPPER(?)
            ORDER BY site_count DESC
            LIMIT 1
            """,
            (gene,),
        ).fetchone()
        if row:
            pdict = dict(row)
            pdict["max_functional_score"] = round_opt(pdict.get("max_functional_score"), 4)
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
            if top_site:
                ts = dict(top_site)
                ts["functional_score"] = round_opt(ts.get("functional_score"), 4)
                pdict["top_site"] = ts
            else:
                pdict["top_site"] = None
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


def export_search_index(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = []
    cursor = conn.execute(
        """
        SELECT
            uniprot, gene_name, gene_synonyms, entry_name, protein_name,
            site_count, max_functional_score, cell_func_site_count,
            ppi_reg_count, variant_near_site_count, known_substrate_count
        FROM proteins
        ORDER BY COALESCE(site_count, 0) DESC, COALESCE(gene_name, '') ASC, uniprot ASC
        """
    )
    for r in cursor:
        rows.append(
            [
                str_or_empty(r["uniprot"]),
                str_or_empty(r["gene_name"]),
                str_or_empty(r["gene_synonyms"]),
                str_or_empty(r["entry_name"]),
                str_or_empty(r["protein_name"]),
                int_or_zero(r["site_count"]),
                round_opt(r["max_functional_score"], 4),
                int_or_zero(r["cell_func_site_count"]),
                int_or_zero(r["ppi_reg_count"]),
                int_or_zero(r["variant_near_site_count"]),
                int_or_zero(r["known_substrate_count"]),
            ]
        )
    return {"fields": SEARCH_FIELDS, "rows": rows}


def export_explore_index(conn: sqlite3.Connection) -> dict[str, Any]:
    # Precompute PPI direction bitmask per site_id: 1 = stabilizing (beta > 0), 2 = destabilizing (beta < 0)
    ppi_dir_map: dict[str, int] = {}
    for r in conn.execute("SELECT site_id, beta FROM ppi_regulations"):
        sid = r["site_id"]
        beta = r["beta"]
        if beta is None:
            continue
        flag = ppi_dir_map.get(sid, 0)
        if beta > 0:
            flag |= 1
        elif beta < 0:
            flag |= 2
        ppi_dir_map[sid] = flag

    rows = []
    cursor = conn.execute(
        """
        SELECT
            s.site_id, s.site_key, s.uniprot, p.gene_name,
            s.position, s.residue, s.functional_score,
            s.is_known_psp, s.is_hotspot, s.is_interface,
            s.has_cell_func, s.has_hc_cell_func, s.hc_cell_funcs,
            s.ppi_reg_count, s.has_interface_ppi, s.kinase_count,
            s.nearby_pathogenic_variants, s.spectral_counts, s.w0_mya,
            s.pillar_ms, s.pillar_evolution, s.pillar_structure, s.pillar_regulation
        FROM ptm_sites s
        LEFT JOIN proteins p ON s.uniprot = p.uniprot
        ORDER BY s.functional_score DESC NULLS LAST, s.site_key ASC
        """
    )
    for r in cursor:
        sid = r["site_id"]
        rows.append(
            [
                sid,
                r["site_key"],
                r["uniprot"],
                str_or_empty(r["gene_name"]),
                int(r["position"]),
                r["residue"],
                round_opt(r["functional_score"], 4),
                int_or_zero(r["is_known_psp"]),
                int_or_zero(r["is_hotspot"]),
                int_or_zero(r["is_interface"]),
                int_or_zero(r["has_cell_func"]),
                int_or_zero(r["has_hc_cell_func"]),
                str_or_empty(r["hc_cell_funcs"]),
                int_or_zero(r["ppi_reg_count"]),
                int_or_zero(r["has_interface_ppi"]),
                int_or_zero(r["kinase_count"]),
                int_or_zero(r["nearby_pathogenic_variants"]),
                r["spectral_counts"],
                round_opt(r["w0_mya"], 1),
                round_opt(r["pillar_ms"], 3),
                round_opt(r["pillar_evolution"], 3),
                round_opt(r["pillar_structure"], 3),
                round_opt(r["pillar_regulation"], 3),
                ppi_dir_map.get(sid, 0),
            ]
        )
    return {"fields": EXPLORE_FIELDS, "rows": rows}


def _format_site(row: sqlite3.Row) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for col in SITE_SCALAR_COLS:
        val = row[col]
        if val is None:
            continue
        if col in SITE_OMIT_ZERO_COLS and val == 0:
            continue
        if col in SITE_FLOAT_4_COLS:
            val = round_opt(val, 4)
        elif col in SITE_FLOAT_2_COLS:
            val = round_opt(val, 2)
        elif col in SITE_INT_ROUND_COLS:
            rval = round_opt(val, 0)
            val = int(rval) if rval is not None else None
        if val is not None:
            out[col] = val
    return out


def _format_ppi(row: sqlite3.Row) -> dict[str, Any]:
    d = {
        "id": row["id"],
        "site_id": row["site_id"],
        "position": row["position"],
        "residue": row["residue"],
        "gene_y": row["gene_y"],
        "uniprot_y": row["uniprot_y"],
        "beta": round_opt(row["beta"], 4),
        "fdr": sigfig_opt(row["fdr"], 4),
        "pdockq": round_opt(row["pdockq"], 3),
        "interfaces_1": row["interfaces_1"],
        "is_direct_interface": row["is_direct_interface"] or None,
        "is_other_interface": row["is_other_interface"] or None,
        "is_interface_psite": row["is_interface_psite"] or None,
        "is_localization_linked": row["is_localization_linked"] or None,
        "psp_on_function": row["psp_on_function"],
        "psp_on_prot_interact": row["psp_on_prot_interact"],
        "psp_notes": row["psp_notes"],
    }
    return compact_dict(d)


def _format_partner_ppi(row: sqlite3.Row) -> dict[str, Any]:
    d = {
        "id": row["id"],
        "uniprot_x": row["uniprot_x"],
        "gene_x": row["gene_x"],
        "position": row["position"],
        "residue": row["residue"],
        "beta": round_opt(row["beta"], 4),
        "fdr": sigfig_opt(row["fdr"], 4),
        "pdockq": round_opt(row["pdockq"], 3),
    }
    return compact_dict(d)


def export_protein_buckets(conn: sqlite3.Connection) -> tuple[int, int, int, str]:
    # Identify all proteins with >=1 site, >=1 known substrate, OR appearing in ppi_regulations (as X or Y)
    included_proteins: dict[str, dict[str, Any]] = {}
    cursor = conn.execute(
        """
        SELECT
            uniprot, species_id, entry_name, gene_name, gene_synonyms,
            protein_name, length, subcellular_location, function_summary,
            domains_json, site_count, high_score_site_count,
            max_functional_score, cell_func_site_count, ppi_reg_count,
            variant_near_site_count, known_substrate_count
        FROM proteins
        WHERE site_count > 0
           OR known_substrate_count > 0
           OR uniprot IN (SELECT DISTINCT uniprot_x FROM ppi_regulations WHERE uniprot_x IS NOT NULL)
           OR uniprot IN (SELECT DISTINCT uniprot_y FROM ppi_regulations WHERE uniprot_y IS NOT NULL)
        ORDER BY uniprot ASC
        """
    )
    for r in cursor:
        acc = r["uniprot"]
        domains = safe_json_loads(r["domains_json"], default=[]) or []
        pdict = compact_dict(
            {
                "uniprot": acc,
                "species_id": r["species_id"],
                "entry_name": r["entry_name"],
                "gene_name": r["gene_name"],
                "gene_synonyms": r["gene_synonyms"],
                "protein_name": r["protein_name"],
                "length": r["length"],
                "subcellular_location": r["subcellular_location"],
                "function_summary": r["function_summary"],
                "domains": domains,
                "site_count": int_or_zero(r["site_count"]),
                "high_score_site_count": int_or_zero(r["high_score_site_count"]),
                "max_functional_score": round_opt(r["max_functional_score"], 4),
                "cell_func_site_count": int_or_zero(r["cell_func_site_count"]),
                "ppi_reg_count": int_or_zero(r["ppi_reg_count"]),
                "variant_near_site_count": int_or_zero(r["variant_near_site_count"]),
                "known_substrate_count": int_or_zero(r["known_substrate_count"]),
            },
            keep_none_keys={"max_functional_score"},
        )
        included_proteins[acc] = {
            "protein": pdict,
            "sites": [],
            "cellular_functions": [],
            "ppi_regulations": [],
            "partner_in_ppi": [],
            "variants": [],
            "kinases": [],
            "known_substrates": [],
            "signatures": [],
        }

    # 1) Sites
    site_select = ", ".join(SITE_SCALAR_COLS)
    for r in conn.execute(
        f"SELECT {site_select} FROM ptm_sites ORDER BY uniprot ASC, position ASC, residue ASC"
    ):
        acc = r["uniprot"]
        entry = included_proteins.get(acc)
        if entry is not None:
            entry["sites"].append(_format_site(r))

    # 2) Cellular function predictions
    for r in conn.execute(
        """
        SELECT
            site_id, uniprot, position, residue, process_slug,
            prediction_score, is_high_confidence, is_psp_known
        FROM cellular_function_predictions
        ORDER BY uniprot ASC, position ASC, process_slug ASC
        """
    ):
        entry = included_proteins.get(r["uniprot"])
        if entry is not None:
            entry["cellular_functions"].append(
                compact_dict(
                    {
                        "site_id": r["site_id"],
                        "position": r["position"],
                        "residue": r["residue"],
                        "process_slug": r["process_slug"],
                        "prediction_score": round_opt(r["prediction_score"], 3),
                        "is_high_confidence": r["is_high_confidence"] or None,
                        "is_psp_known": r["is_psp_known"] or None,
                    }
                )
            )

    # 3) PPI regulations (both X and Y)
    for r in conn.execute(
        """
        SELECT * FROM ppi_regulations
        ORDER BY fdr ASC, ABS(beta) DESC
        """
    ):
        entry_x = included_proteins.get(r["uniprot_x"])
        if entry_x is not None:
            entry_x["ppi_regulations"].append(_format_ppi(r))
        uy = r["uniprot_y"]
        if uy:
            entry_y = included_proteins.get(uy)
            if entry_y is not None:
                entry_y["partner_in_ppi"].append(_format_partner_ppi(r))

    # 4) Disease variants
    for r in conn.execute(
        """
        SELECT
            id, uniprot, position, ref_aa, alt_aa, aa_change,
            variant_id, clinical_significance, dbsnp, disease_name,
            nearest_site_id, distance_to_site
        FROM disease_variants
        ORDER BY
            uniprot ASC,
            CASE clinical_significance WHEN 'LP/P' THEN 0 WHEN 'US' THEN 1 ELSE 2 END,
            ABS(COALESCE(distance_to_site, 999)) ASC,
            position ASC
        """
    ):
        entry = included_proteins.get(r["uniprot"])
        if entry is not None:
            d = dict(r)
            d.pop("uniprot", None)
            entry["variants"].append(compact_dict(d))

    # 5) Kinase substrates (upstream kinases/phosphatases acting on this protein's sites)
    for r in conn.execute(
        """
        SELECT
            id, site_id, substrate_uniprot, position, residue,
            enzyme_uniprot, enzyme_gene, modification, sources,
            references_pmids, curation_effort, license_tier, effect
        FROM kinase_substrates
        ORDER BY
            substrate_uniprot ASC,
            position ASC,
            COALESCE(curation_effort, 0) DESC,
            enzyme_gene ASC
        """
    ):
        entry = included_proteins.get(r["substrate_uniprot"])
        if entry is not None:
            d = dict(r)
            d.pop("substrate_uniprot", None)
            if d.get("modification") == "phosphorylation":
                d.pop("modification", None)
            raw_pmids = d.get("references_pmids")
            if raw_pmids:
                pmids = [x for x in re.split(r"[;,|\s]+", str(raw_pmids)) if x.isdigit()][:3]
                d["references_pmids"] = ";".join(pmids) if pmids else None
            entry["kinases"].append(compact_dict(d))

    # 5b) Reverse lookup: known_substrates catalyzed by this protein (enzyme -> substrates, capped at 500)
    for r in conn.execute(
        """
        SELECT
            ks.enzyme_uniprot,
            ks.site_id,
            ks.substrate_uniprot,
            COALESCE(p.gene_name, ks.substrate_uniprot) AS substrate_gene,
            ks.position,
            ks.residue,
            s.functional_score,
            ks.modification,
            ks.effect,
            ks.sources,
            ks.license_tier,
            ks.references_pmids
        FROM kinase_substrates ks
        LEFT JOIN ptm_sites s ON ks.site_id = s.site_id
        LEFT JOIN proteins p ON ks.substrate_uniprot = p.uniprot
        WHERE ks.enzyme_uniprot IS NOT NULL
        ORDER BY
            ks.enzyme_uniprot ASC,
            s.functional_score DESC NULLS LAST,
            substrate_gene ASC,
            ks.position ASC
        """
    ):
        entry = included_proteins.get(r["enzyme_uniprot"])
        if entry is None:
            continue
        if len(entry["known_substrates"]) >= 500:
            continue
        raw_pmids = r["references_pmids"]
        pmids_str = None
        if raw_pmids:
            pmids = [x for x in re.split(r"[;,|\s]+", str(raw_pmids)) if x.isdigit()][:3]
            pmids_str = ";".join(pmids) if pmids else None
        entry["known_substrates"].append(
            compact_dict(
                {
                    "site_id": r["site_id"],
                    "substrate_uniprot": r["substrate_uniprot"],
                    "substrate_gene": r["substrate_gene"],
                    "position": r["position"],
                    "residue": r["residue"],
                    "functional_score": round_opt(r["functional_score"], 4),
                    "modification": r["modification"],
                    "effect": r["effect"],
                    "sources": r["sources"],
                    "license_tier": r["license_tier"],
                    "references_pmids": pmids_str,
                }
            )
        )

    # 6) PTMsigDB signatures
    for r in conn.execute(
        """
        SELECT
            id, site_id, uniprot, position, residue,
            signature_name, category, direction
        FROM ptmsigdb_signatures
        ORDER BY uniprot ASC, position ASC, category ASC, signature_name ASC
        """
    ):
        entry = included_proteins.get(r["uniprot"])
        if entry is not None:
            d = dict(r)
            d.pop("uniprot", None)
            entry["signatures"].append(compact_dict(d))

    # Partition into 256 deterministic MD5 buckets (00..ff), omitting empty auxiliary lists
    buckets: dict[str, dict[str, Any]] = {f"{i:02x}": {} for i in range(256)}
    for acc, payload in included_proteins.items():
        slim = {"protein": payload["protein"], "sites": payload["sites"]}
        for aux_key in (
            "cellular_functions",
            "ppi_regulations",
            "partner_in_ppi",
            "variants",
            "kinases",
            "known_substrates",
            "signatures",
        ):
            if payload[aux_key]:
                slim[aux_key] = payload[aux_key]
        buckets[md5_bucket(acc)][acc] = slim

    PROTEINS_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    max_bucket_bytes = 0
    max_bucket_name = ""

    for bname, bdata in sorted(buckets.items()):
        sz = write_json(PROTEINS_DIR / f"{bname}.json", bdata)
        total_bytes += sz
        if sz > max_bucket_bytes:
            max_bucket_bytes = sz
            max_bucket_name = f"proteins/{bname}.json"

    return len(included_proteins), total_bytes, max_bucket_bytes, max_bucket_name


def main() -> None:
    t0 = time.time()
    if not DB_PATH.exists():
        raise FileNotFoundError(f"SQLite database not found: {DB_PATH}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROTEINS_DIR.mkdir(parents=True, exist_ok=True)

    uri = f"file:{DB_PATH.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row

    try:
        print(f"Exporting static JSON from {DB_PATH} -> {OUT_DIR}")

        stats_data = export_stats(conn)
        stats_sz = write_json(OUT_DIR / "stats.json", stats_data)
        print(f"  stats.json:         {stats_sz / 1024:8.1f} KB")

        search_data = export_search_index(conn)
        search_sz = write_json(OUT_DIR / "search_index.json", search_data)
        print(
            f"  search_index.json:  {search_sz / (1024 * 1024):8.2f} MB "
            f"({len(search_data['rows']):,} proteins)"
        )

        explore_data = export_explore_index(conn)
        explore_sz = write_json(OUT_DIR / "explore_index.json", explore_data)
        print(
            f"  explore_index.json: {explore_sz / (1024 * 1024):8.2f} MB "
            f"({len(explore_data['rows']):,} sites)"
        )

        n_prots, prot_bytes, max_b_bytes, max_b_name = export_protein_buckets(conn)
        print(
            f"  proteins/*.json:    {prot_bytes / (1024 * 1024):8.2f} MB "
            f"(256 buckets, {n_prots:,} proteins, max bucket {max_b_name} = {max_b_bytes / 1024:.1f} KB)"
        )

        total_bytes = stats_sz + search_sz + explore_sz + prot_bytes
        elapsed = time.time() - t0
        print(
            f"\nDone in {elapsed:.1f}s — Total size: {total_bytes / (1024 * 1024):.2f} MB "
            f"across 259 JSON files."
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
