"""Async httpx live + cached proxies for AlphaFold DB v6, qPTM 3.0, and EBI Variation."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Optional

import httpx

from .db import (
    ALPHAFOLD_CACHE_DIR,
    get_api_cache,
    safe_json_dumps,
    safe_json_loads,
    sanitize_value,
    set_api_cache,
)

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
}

UNIPROT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9\-_]{2,20}$")


def _clean_uniprot(uniprot: str) -> str:
    cleaned = uniprot.strip().upper()
    if not UNIPROT_RE.match(cleaned):
        raise ValueError(f"Invalid UniProt accession: {uniprot}")
    return cleaned


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "" or val == "NA" or val == "NaN":
        return None
    try:
        f = float(val)
        return sanitize_value(f)
    except (ValueError, TypeError):
        return None


def _to_int(val: Any) -> Optional[int]:
    if val is None or val == "" or val == "NA":
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return None


# ---------------------------------------------------------------------------
# AlphaFold DB v6
# ---------------------------------------------------------------------------


async def get_alphafold_meta(uniprot: str) -> dict[str, Any]:
    """Fetch and cache AlphaFold DB v6 prediction metadata for a UniProt accession."""
    acc = _clean_uniprot(uniprot)
    ALPHAFOLD_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    meta_path = ALPHAFOLD_CACHE_DIR / f"{acc}.meta.json"

    if meta_path.exists() and meta_path.stat().st_size > 0:
        cached = safe_json_loads(meta_path.read_text(encoding="utf-8"))
        if isinstance(cached, dict) and "available" in cached:
            cached["cached"] = True
            return cached

    url = f"https://alphafold.ebi.ac.uk/api/prediction/{acc}"
    try:
        async with httpx.AsyncClient(
            headers=BROWSER_HEADERS, timeout=20.0, follow_redirects=True
        ) as client:
            resp = await client.get(url)
            if resp.status_code == 404:
                result = {
                    "available": False,
                    "uniprot": acc,
                    "entryId": None,
                    "cifUrl": None,
                    "pdbUrl": None,
                    "globalMetricValue": None,
                    "fractionPlddtVeryHigh": None,
                    "modelCreatedDate": None,
                    "latestVersion": None,
                    "localCifEndpoint": None,
                    "cached": False,
                }
                _atomic_write_text(meta_path, safe_json_dumps(result))
                return result
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        return {
            "available": False,
            "uniprot": acc,
            "entryId": None,
            "cifUrl": None,
            "pdbUrl": None,
            "globalMetricValue": None,
            "fractionPlddtVeryHigh": None,
            "modelCreatedDate": None,
            "latestVersion": None,
            "localCifEndpoint": None,
            "cached": False,
            "error": f"AlphaFold DB upstream error: {exc}",
        }

    entries = data if isinstance(data, list) else [data] if isinstance(data, dict) else []
    if not entries:
        result = {
            "available": False,
            "uniprot": acc,
            "entryId": None,
            "cifUrl": None,
            "pdbUrl": None,
            "globalMetricValue": None,
            "fractionPlddtVeryHigh": None,
            "modelCreatedDate": None,
            "latestVersion": None,
            "localCifEndpoint": None,
            "cached": False,
        }
        _atomic_write_text(meta_path, safe_json_dumps(result))
        return result

    # Prefer canonical F1 fragment if multiple entries are returned
    entry = next(
        (e for e in entries if str(e.get("entryId", "")).endswith("-F1")),
        entries[0],
    )

    result = sanitize_value(
        {
            "available": True,
            "uniprot": acc,
            "entryId": entry.get("entryId") or f"AF-{acc}-F1",
            "cifUrl": entry.get("cifUrl"),
            "pdbUrl": entry.get("pdbUrl"),
            "bcifUrl": entry.get("bcifUrl"),
            "paeImageUrl": entry.get("paeImageUrl"),
            "globalMetricValue": _to_float(entry.get("globalMetricValue")),
            "fractionPlddtVeryHigh": _to_float(entry.get("fractionPlddtVeryHigh")),
            "fractionPlddtConfident": _to_float(entry.get("fractionPlddtConfident")),
            "fractionPlddtLow": _to_float(entry.get("fractionPlddtLow")),
            "fractionPlddtVeryLow": _to_float(entry.get("fractionPlddtVeryLow")),
            "modelCreatedDate": entry.get("modelCreatedDate"),
            "latestVersion": entry.get("latestVersion"),
            "uniprotStart": _to_int(entry.get("uniprotStart")),
            "uniprotEnd": _to_int(entry.get("uniprotEnd")),
            "localCifEndpoint": f"/api/alphafold/{acc}/cif",
            "cached": False,
        }
    )
    _atomic_write_text(meta_path, safe_json_dumps(result))
    return result


async def get_alphafold_cif(uniprot: str) -> Optional[Path]:
    """Download and cache the AlphaFold v6 mmCIF file, returning its local Path."""
    acc = _clean_uniprot(uniprot)
    ALPHAFOLD_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cif_path = ALPHAFOLD_CACHE_DIR / f"{acc}.cif"

    if cif_path.exists() and cif_path.stat().st_size > 100:
        return cif_path

    meta = await get_alphafold_meta(acc)
    if not meta.get("available"):
        return None

    cif_url = meta.get("cifUrl") or f"https://alphafold.ebi.ac.uk/files/AF-{acc}-F1-model_v6.cif"
    cif_headers = {
        **BROWSER_HEADERS,
        "Accept": "text/plain, chemical/x-mmcif, */*",
    }
    try:
        async with httpx.AsyncClient(
            headers=cif_headers, timeout=30.0, follow_redirects=True
        ) as client:
            resp = await client.get(cif_url)
            resp.raise_for_status()
            content = resp.content
            if not content or len(content) < 100:
                return None
            _atomic_write_bytes(cif_path, content)
            return cif_path
    except Exception:
        return None


def _atomic_write_text(path: Path, text: str) -> None:
    tmp_path = path.with_suffix(path.suffix + f".tmp.{os.getpid()}")
    tmp_path.write_text(text, encoding="utf-8")
    tmp_path.replace(path)


def _atomic_write_bytes(path: Path, content: bytes) -> None:
    tmp_path = path.with_suffix(path.suffix + f".tmp.{os.getpid()}")
    tmp_path.write_bytes(content)
    tmp_path.replace(path)


# ---------------------------------------------------------------------------
# qPTM 3.0
# ---------------------------------------------------------------------------


async def get_qptm_protein(
    uniprot: str,
    local_signatures: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Fetch and cache qPTM 3.0 protein-level regulation summary."""
    acc = _clean_uniprot(uniprot)
    cache_key = f"qptm:protein:v1:{acc}"
    sigs = local_signatures or []

    cached = get_api_cache(cache_key)
    if isinstance(cached, dict):
        return {**cached, "signatures": sigs, "cached": True}

    url = f"https://qptm.omicsbio.info/api/protein.php?uniprot_ac={acc}"
    try:
        async with httpx.AsyncClient(
            headers=BROWSER_HEADERS, timeout=15.0, follow_redirects=True
        ) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            raw = resp.json()
    except Exception as exc:
        return {
            "available": False,
            "uniprot": acc,
            "gene": None,
            "organism": None,
            "total_events": 0,
            "total_sites": 0,
            "total_conditions": 0,
            "modifications": [],
            "ptm_sites": [],
            "phospho_sites": [],
            "conditions": [],
            "signatures": sigs,
            "cached": False,
            "error": f"qPTM 3.0 upstream unavailable: {exc}",
        }

    if not isinstance(raw, dict) or raw.get("error"):
        result = {
            "available": False,
            "uniprot": acc,
            "gene": None,
            "organism": None,
            "total_events": 0,
            "total_sites": 0,
            "total_conditions": 0,
            "modifications": [],
            "ptm_sites": [],
            "phospho_sites": [],
            "conditions": [],
        }
        set_api_cache(cache_key, result)
        return {**result, "signatures": sigs, "cached": False}

    raw_sites = raw.get("ptm_sites") or []
    phospho_sites = [
        s
        for s in raw_sites
        if str(s.get("ptm_type", "")).lower().startswith("phospho")
    ]
    phospho_sites.sort(key=lambda x: (_to_int(x.get("position")) or 0))

    raw_conditions = raw.get("conditions") or []

    result = sanitize_value(
        {
            "available": True,
            "uniprot": acc,
            "gene": raw.get("gene"),
            "organism": raw.get("organism"),
            "total_events": _to_int(raw.get("total_events")) or 0,
            "total_sites": _to_int(raw.get("total_sites")) or 0,
            "total_conditions": _to_int(raw.get("total_conditions")) or 0,
            "modifications": raw.get("modifications") or [],
            "ptm_sites": raw_sites,
            "phospho_sites": phospho_sites,
            "conditions": raw_conditions[:200],
        }
    )
    set_api_cache(cache_key, result)
    return {**result, "signatures": sigs, "cached": False}


async def get_qptm_site(uniprot: str, position: int) -> dict[str, Any]:
    """Fetch and cache qPTM 3.0 site-level quantitative regulation events."""
    acc = _clean_uniprot(uniprot)
    cache_key = f"qptm:site:v1:{acc}:{position}"

    cached = get_api_cache(cache_key)
    if isinstance(cached, dict):
        return {**cached, "cached": True}

    url = f"https://qptm.omicsbio.info/api/site.php?uniprot_ac={acc}&position={position}"
    try:
        async with httpx.AsyncClient(
            headers=BROWSER_HEADERS, timeout=15.0, follow_redirects=True
        ) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            raw = resp.json()
    except Exception as exc:
        return {
            "available": False,
            "uniprot": acc,
            "position": position,
            "summaries": [],
            "events": [],
            "summary": {
                "total_events": 0,
                "upregulated_count": 0,
                "downregulated_count": 0,
                "condition_types": {},
            },
            "cached": False,
            "error": f"qPTM 3.0 upstream unavailable: {exc}",
        }

    raw_events = raw.get("events") if isinstance(raw, dict) else []
    summaries = raw.get("summaries") if isinstance(raw, dict) else []
    if not isinstance(raw_events, list):
        raw_events = []

    events: list[dict[str, Any]] = []
    up_count = 0
    down_count = 0
    cond_type_counts: dict[str, int] = {}

    for ev in raw_events:
        if not isinstance(ev, dict):
            continue
        log2_ratio = _to_float(ev.get("log2_ratio"))
        p_value = _to_float(ev.get("p_value"))
        fdr = _to_float(ev.get("fdr"))
        proteome_log2 = _to_float(ev.get("proteome_log2_ratio"))
        proteome_p = _to_float(ev.get("proteome_p_value"))
        ctype = ev.get("condition_type") or "other"
        cond_type_counts[ctype] = cond_type_counts.get(ctype, 0) + 1

        if log2_ratio is not None:
            if log2_ratio >= 0.5:
                up_count += 1
            elif log2_ratio <= -0.5:
                down_count += 1

        events.append(
            {
                "pmid": str(ev.get("pmid")) if ev.get("pmid") is not None else None,
                "uniprot_ac": ev.get("uniprot_ac") or acc,
                "gene": ev.get("gene"),
                "position": _to_int(ev.get("position")) or position,
                "ptm_type": ev.get("ptm_type"),
                "sample": ev.get("sample"),
                "sample_type": ev.get("sample_type"),
                "condition": ev.get("condition"),
                "detail_condition": ev.get("detail_condition"),
                "condition_type": ctype,
                "condition_perturbation": ev.get("condition_perturbation"),
                "condition_factor": ev.get("condition_factor"),
                "condition_ontology_id": ev.get("condition_ontology_id"),
                "resource_title": ev.get("resource_title"),
                "label_method": ev.get("label_method"),
                "enrichment_method": ev.get("enrichment_method"),
                "log2_ratio": log2_ratio,
                "p_value": p_value,
                "fdr": fdr,
                "fdr_flag": bool(ev.get("fdr_flag")),
                "proteome_log2_ratio": proteome_log2,
                "proteome_p_value": proteome_p,
                "has_time_course": bool(ev.get("has_time_course")),
                "stars": _to_int(ev.get("stars")),
                "qptm_count": _to_int(ev.get("qptm_count")),
                "in_psp": bool(ev.get("in_psp")),
            }
        )

    # Sort by absolute log2_ratio descending (None last)
    events.sort(
        key=lambda e: (
            e["log2_ratio"] is None,
            -(abs(e["log2_ratio"]) if e["log2_ratio"] is not None else 0.0),
        )
    )

    result = sanitize_value(
        {
            "available": True,
            "uniprot": acc,
            "position": position,
            "summaries": summaries or [],
            "events": events,
            "summary": {
                "total_events": len(events),
                "upregulated_count": up_count,
                "downregulated_count": down_count,
                "condition_types": cond_type_counts,
            },
        }
    )
    set_api_cache(cache_key, result)
    return {**result, "cached": False}


# ---------------------------------------------------------------------------
# EBI Proteins Variation
# ---------------------------------------------------------------------------


async def get_ebi_variants(
    uniprot: str,
    phospho_sites: list[dict[str, Any]],
    window: int = 7,
) -> dict[str, Any]:
    """Fetch, filter (±7 aa of phosphosites), and cache EBI Proteins Variation data."""
    acc = _clean_uniprot(uniprot)
    cache_key = f"ebi:variation:v1:{acc}"

    cached = get_api_cache(cache_key)
    if isinstance(cached, dict):
        return {**cached, "cached": True}

    url = f"https://www.ebi.ac.uk/proteins/api/variation/{acc}"
    headers = {**BROWSER_HEADERS, "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(
            headers=headers, timeout=25.0, follow_redirects=True
        ) as client:
            resp = await client.get(url)
            if resp.status_code == 404:
                empty = _empty_ebi_result(acc)
                set_api_cache(cache_key, empty)
                return {**empty, "cached": False}
            resp.raise_for_status()
            raw = resp.json()
    except Exception as exc:
        return {
            **_empty_ebi_result(acc),
            "available": False,
            "cached": False,
            "error": f"EBI Proteins Variation upstream error: {exc}",
        }

    features = raw.get("features") if isinstance(raw, dict) else []
    if not isinstance(features, list):
        features = []

    # Build fast lookup of phosphosite positions
    site_positions: list[tuple[int, dict[str, Any]]] = []
    for s in phospho_sites:
        pos = _to_int(s.get("position"))
        if pos is not None:
            site_positions.append((pos, s))

    matched_variants: list[dict[str, Any]] = []
    pathogenic_count = 0
    clinvar_pathogenic_count = 0
    cosmic_count = 0
    tcga_count = 0
    gnomad_count = 0
    somatic_count = 0
    exact_site_count = 0

    for feat in features:
        if not isinstance(feat, dict):
            continue
        pos = _to_int(feat.get("begin"))
        if pos is None:
            continue

        # Find nearest phosphosite within ±window
        nearest_site = None
        nearest_dist: Optional[int] = None
        for sp, sdict in site_positions:
            dist = pos - sp
            if abs(dist) <= window:
                if nearest_dist is None or abs(dist) < abs(nearest_dist):
                    nearest_dist = dist
                    nearest_site = sdict

        if nearest_site is None or nearest_dist is None:
            continue

        consequence = str(feat.get("consequenceType") or "")
        clin_sigs_raw = feat.get("clinicalSignificances") or []
        associations_raw = feat.get("association") or []

        is_missense = "missense" in consequence.lower() or "nonsense" in consequence.lower() or "stop" in consequence.lower()
        has_clinical = bool(clin_sigs_raw) or bool(associations_raw)
        if not (is_missense or has_clinical):
            continue

        wild_type = feat.get("wildType") or ""
        alt_seq = feat.get("alternativeSequence") or ""
        aa_change = f"{wild_type}{pos}{alt_seq}" if (wild_type and alt_seq) else str(pos)

        clin_labels: list[str] = []
        is_pathogenic = False
        is_benign = False
        is_clinvar_pathogenic = False
        sources_set: set[str] = set()

        for cs in clin_sigs_raw:
            if not isinstance(cs, dict):
                continue
            ctype = str(cs.get("type") or "").strip()
            cs_sources = [str(x) for x in (cs.get("sources") or []) if x]
            for src in cs_sources:
                sources_set.add(src)
            if ctype:
                clin_labels.append(ctype)
                low = ctype.lower()
                if "pathogenic" in low and "benign" not in low:
                    is_pathogenic = True
                    if any("clinvar" in s.lower() for s in cs_sources):
                        is_clinvar_pathogenic = True
                elif "benign" in low:
                    is_benign = True

        diseases: list[str] = []
        for assoc in associations_raw:
            if not isinstance(assoc, dict):
                continue
            name = assoc.get("name")
            if name and name not in diseases:
                diseases.append(str(name))
            if assoc.get("disease"):
                is_pathogenic = is_pathogenic or ("disease" in str(assoc.get("description", "")).lower())

        xref_ids: list[str] = []
        has_cosmic = False
        has_tcga = False
        has_gnomad = False
        for xr in feat.get("xrefs") or []:
            if not isinstance(xr, dict):
                continue
            xname = str(xr.get("name") or "")
            xid = str(xr.get("id") or "")
            if xname:
                low_name = xname.lower()
                if "cosmic" in low_name:
                    sources_set.add("COSMIC")
                    has_cosmic = True
                if "tcga" in low_name:
                    sources_set.add("TCGA")
                    has_tcga = True
                if "gnomad" in low_name:
                    sources_set.add("gnomAD")
                    has_gnomad = True
                if "clinvar" in low_name:
                    sources_set.add("ClinVar")
                if "dbsnp" in low_name or xid.startswith("rs"):
                    sources_set.add("dbSNP")
                if "uniprot" in low_name:
                    sources_set.add("UniProt")
            if xid and xid not in xref_ids and len(xref_ids) < 6:
                xref_ids.append(xid)

        somatic = bool(feat.get("somaticStatus"))
        polyphen_score = None
        sift_score = None
        for pred in feat.get("predictions") or []:
            if not isinstance(pred, dict):
                continue
            alg = str(pred.get("predAlgorithmNameType") or "").lower()
            if "polyphen" in alg and polyphen_score is None:
                polyphen_score = _to_float(pred.get("score"))
            elif "sift" in alg and sift_score is None:
                sift_score = _to_float(pred.get("score"))

        if is_pathogenic:
            pathogenic_count += 1
        if is_clinvar_pathogenic:
            clinvar_pathogenic_count += 1
        if has_cosmic:
            cosmic_count += 1
        if has_tcga:
            tcga_count += 1
        if has_gnomad:
            gnomad_count += 1
        if somatic:
            somatic_count += 1
        if nearest_dist == 0:
            exact_site_count += 1

        matched_variants.append(
            {
                "position": pos,
                "wild_type": wild_type,
                "alt_aa": alt_seq,
                "aa_change": aa_change,
                "consequence_type": consequence,
                "clinical_significances": list(dict.fromkeys(clin_labels)),
                "is_pathogenic": is_pathogenic,
                "is_benign": is_benign,
                "somatic_status": somatic,
                "sources": sorted(sources_set),
                "diseases": diseases[:5],
                "xref_ids": xref_ids,
                "nearest_site_id": nearest_site.get("site_id"),
                "nearest_site_key": nearest_site.get("site_key"),
                "nearest_site_position": _to_int(nearest_site.get("position")),
                "nearest_site_residue": nearest_site.get("residue"),
                "distance_to_site": nearest_dist,
                "abs_distance": abs(nearest_dist),
                "polyphen_score": polyphen_score,
                "sift_score": sift_score,
            }
        )

    matched_variants.sort(
        key=lambda v: (
            not v["is_pathogenic"],
            v["abs_distance"],
            not v["somatic_status"],
            v["position"],
        )
    )

    result = sanitize_value(
        {
            "available": True,
            "uniprot": acc,
            "window": window,
            "summary": {
                "total_protein_variants": len(features),
                "near_site_variant_count": len(matched_variants),
                "exact_site_variant_count": exact_site_count,
                "pathogenic_count": pathogenic_count,
                "clinvar_pathogenic_count": clinvar_pathogenic_count,
                "cosmic_count": cosmic_count,
                "tcga_count": tcga_count,
                "gnomad_count": gnomad_count,
                "somatic_count": somatic_count,
            },
            "variants": matched_variants[:500],
            "truncated": len(matched_variants) > 500,
        }
    )
    set_api_cache(cache_key, result)
    return {**result, "cached": False}


def _empty_ebi_result(acc: str) -> dict[str, Any]:
    return {
        "available": True,
        "uniprot": acc,
        "window": 7,
        "summary": {
            "total_protein_variants": 0,
            "near_site_variant_count": 0,
            "exact_site_variant_count": 0,
            "pathogenic_count": 0,
            "clinvar_pathogenic_count": 0,
            "cosmic_count": 0,
            "tcga_count": 0,
            "gnomad_count": 0,
            "somatic_count": 0,
        },
        "variants": [],
        "truncated": False,
    }
