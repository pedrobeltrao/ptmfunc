import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import SearchBox from './SearchBox';

export default function Navbar() {
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            pS
          </span>
          <span className="brand-text">PTMfunc</span>
          <span className="brand-sub">Functional PTM Atlas</span>
        </Link>

        {!isHome && (
          <div className="navbar-search">
            <SearchBox
              variant="compact"
              placeholder="Search gene, UniProt, or site (TP53 S15)..."
            />
          </div>
        )}

        <nav className="navbar-links" aria-label="Primary navigation">
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Search
          </NavLink>
          <NavLink to="/explore" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Explore
          </NavLink>
          <NavLink to="/batch" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Batch Lookup
          </NavLink>
          <NavLink to="/about" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            About &amp; Methods
          </NavLink>
        </nav>

        <div className="navbar-scope" title="Extensible multi-species and multi-PTM architecture">
          <span className="scope-pill">
            Species: <strong><em>H. sapiens</em></strong>
          </span>
          <span className="scope-pill">
            PTM: <strong>Phosphorylation</strong>
          </span>
        </div>
      </div>
    </header>
  );
}
