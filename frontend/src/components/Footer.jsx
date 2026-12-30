import React from 'react';
import { Link } from 'react-router-dom';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div>
          <strong style={{ color: 'var(--ink-primary)' }}>PTMfunc</strong> — Functional landscape of
          post-translational modifications. Integrating Ochoa et al. (2020), van Gerwen et al.
          (2026), and Ogata et al. (2026) with AlphaFold DB v6, UniProt, OmniPath, PTMsigDB, and
          qPTM 3.0.
        </div>
        <div className="footer-links">
          <Link to="/explore">Site Explorer</Link>
          <Link to="/batch">Batch Lookup</Link>
          <Link to="/about">Methods &amp; Citations</Link>
        </div>
      </div>
    </footer>
  );
}
