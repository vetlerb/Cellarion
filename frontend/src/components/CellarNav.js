import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import './CellarNav.css';

/**
 * Shared cellar view switcher — the same strip on every cellar page so users
 * can hop between views (bottles, racks, 3D room, history, cellar book)
 * without going back through the cellar landing first. Grew out of the menu
 * cleanup: destinations live here, actions live in the ⋮ menu.
 *
 * `active`   — 'bottles' | 'overview' | 'racks' | 'room' | 'history' | 'book'
 * `children` — optional custom leading tabs; when present the built-in
 *              Bottles + Overview links are omitted (CellarDetail injects its
 *              in-page Bottles/Overview toggle instead). On every other cellar
 *              page they render as links so Overview is reachable everywhere.
 */
function CellarNav({ cellarId, active, children }) {
  const { t } = useTranslation();

  // On a phone the strip is wider than the screen. A tab that is not fully in
  // view is centred, so the page's own tab shows and so do its neighbours. Only
  // the strip moves: scrollIntoView could move the page as well.
  const navRef = useRef(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const tab = nav?.querySelector('[aria-current="page"]');
    if (!tab) return;
    const strip = nav.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left >= strip.left && box.right <= strip.right) return;
    nav.scrollLeft += box.left - strip.left - (strip.width - box.width) / 2;
  }, [active]);

  const views = [
    ...(children ? [] : [
      { key: 'bottles', to: `/cellars/${cellarId}`, label: t('cellarDetail.tabBottles') },
      { key: 'overview', to: `/cellars/${cellarId}?tab=overview`, label: t('cellarDetail.tabOverview') },
    ]),
    { key: 'racks', to: `/cellars/${cellarId}/racks`, label: t('cellarDetail.racks') },
    { key: 'room', to: `/cellars/${cellarId}/room`, label: t('cellarDetail.roomView', 'Room View') },
    { key: 'history', to: `/cellars/${cellarId}/history`, label: t('cellarDetail.history') },
    { key: 'book', to: `/cellars/${cellarId}/book`, label: t('cellarBook.linkBtn', 'Cellar Book') },
  ];

  return (
    <nav ref={navRef} className="cellar-nav" aria-label={t('cellarNav.aria', 'Cellar views')}>
      {children}
      {views.map(v => (
        <Link
          key={v.key}
          to={v.to}
          className={`cellar-nav-tab ${active === v.key ? 'active' : ''}`}
          aria-current={active === v.key ? 'page' : undefined}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  );
}

export default CellarNav;
