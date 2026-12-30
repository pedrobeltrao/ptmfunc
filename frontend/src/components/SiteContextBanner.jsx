import React from 'react';
import { Info } from 'lucide-react';

/**
 * Shared compact editorial info bar rendered at the top of a modality tab
 * whenever the currently selected phosphosite has no data in that modality,
 * while offering up to 4 quick-jump pills to sites on the protein that do.
 */
export default function SiteContextBanner({
  message,
  jumpSites = [],
  onSelectSite,
  action = null,
  tone = 'info',
}) {
  const pills = (jumpSites || []).filter((j) => j && j.site).slice(0, 4);

  return (
    <div
      className={`site-context-banner ${tone === 'caution' ? 'site-context-banner--caution' : ''}`}
      role="status"
    >
      <div className="site-context-banner-main">
        <Info size={15} className="site-context-banner-icon" aria-hidden="true" />
        <div className="site-context-banner-text">{message}</div>
      </div>

      {(pills.length > 0 || action) && (
        <div className="site-context-banner-actions">
          {pills.length > 0 && (
            <div className="site-context-banner-jumps">
              <span className="site-context-banner-jumps-lbl">Jump to site with data:</span>
              {pills.map((item) => {
                const key = item.site.site_id || `${item.site.residue}${item.site.position}`;
                const lbl = item.label || `${item.site.residue}${item.site.position}`;
                return (
                  <button
                    key={key}
                    type="button"
                    className="btn btn-sm site-context-jump-pill"
                    onClick={() => onSelectSite?.(item.site)}
                    title={item.title || `Select ${lbl}`}
                  >
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {lbl}
                    </span>
                    {item.detail && <span className="text-subtle">{item.detail}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {action}
        </div>
      )}
    </div>
  );
}
