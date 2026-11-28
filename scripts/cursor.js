/* Accidental Graphics: site-wide pixel cursors.
 *
 * Three hand-drawn pixel cursors (arrow, pointing hand, text I-beam), built as
 * SVG data URIs from the grids below, so there are no image files and no paths
 * to get wrong. Edit a grid to change a cursor:
 *   . = transparent   B = black   W = white
 * The hotspot is [x, y] in grid cells; PX sets how many CSS px one cell is.
 *
 * How it applies:
 * 1. A zero-specificity base style: arrow on the page and on form controls
 *    (overriding the browser's own `default`), hand on links, I-beam on text fields. It is inserted
 *    first in <head>, so every rule a page or tool writes itself still wins.
 * 2. Existing stylesheet rules that say `cursor: default | pointer | text` are
 *    rewritten to the pixel version with the same keyword as fallback. All other
 *    cursors (crosshair, grab, ew-resize, none, ...) are left alone, so drawing
 *    tools keep their own cursor.
 * Touch devices never show a cursor, so this is a no-op there.
 */
(function () {
  'use strict';

  // Each grid cell is drawn as a PX x PX block of CSS pixels.
  const PX = 2;

  const ART = {
    default: {
      hot: [0, 0],
      rows: [
        'W.......',
        'WW......',
        'WBW.....',
        'WBBW....',
        'WBBBW...',
        'WBBBBW..',
        'WBBBBBW.',
        'WBBBBBBW',
        'WBBBWWWW',
        'WBWWBW..',
        'WW.WBW..',
        'W...WBW.',
        '....WBW.',
        '.....W..',
      ],
    },
    pointer: {
      hot: [4, 0],
      rows: [
        '....B.......',
        '...BWB......',
        '...BWB......',
        '...BWBB.....',
        '...BWBWBB...',
        '...BWBWBWBB.',
        '.B.BWBWBWBWB',
        'BWBBWWWWWWWB',
        'BWWBWWWWWWWB',
        '.BWWWWWWWWWB',
        '..BWWWWWWWB.',
        '...BWWWWWWB.',
        '...BBBBBBBB.',
      ],
    },
    text: {
      hot: [3, 6],
      rows: [
        '.WW.WW.',
        'WBBWBBW',
        '.WWBWW.',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '..WBW..',
        '.WWBWW.',
        'WBBWBBW',
        '.WW.WW.',
      ],
    },
  };

  const FILL = { B: '#000', W: '#fff' };

  function toSvg(rows) {
    const w = rows[0].length;
    const h = rows.length;
    let rects = '';
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const fill = FILL[row[x]];
        if (fill) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
      }
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * PX}" height="${h * PX}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${rects}</svg>`;
  }

  // Hotspot sits in the middle of its cell.
  const CURSOR = {};
  for (const name of Object.keys(ART)) {
    const { rows, hot } = ART[name];
    const hx = Math.floor((hot[0] + 0.5) * PX);
    const hy = Math.floor((hot[1] + 0.5) * PX);
    CURSOR[name] = `url("data:image/svg+xml,${encodeURIComponent(toSvg(rows))}") ${hx} ${hy}, ${name}`;
  }

  // 1. Base style, first in <head> and wrapped in :where() so it never beats a page's own rule.
  const base = document.createElement('style');
  base.id = 'ag-cursor';
  base.textContent = `
:where(html, button, select, input) { cursor: ${CURSOR.default}; }
:where(a[href], area[href], summary) { cursor: ${CURSOR.pointer}; }
:where(textarea, [contenteditable]:not([contenteditable="false"]),
  input:not([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"],
    [type="range"], [type="color"], [type="file"], [type="image"])) { cursor: ${CURSOR.text}; }
`;
  document.head.insertBefore(base, document.head.firstChild);

  // 2. Swap default/pointer/text in the page's own stylesheets for the pixel versions.
  const seen = new WeakSet();

  function walk(rules) {
    for (const rule of rules) {
      if (rule.style) {
        const value = rule.style.getPropertyValue('cursor').trim();
        if (CURSOR[value]) {
          rule.style.setProperty('cursor', CURSOR[value], rule.style.getPropertyPriority('cursor'));
        }
      }
      if (rule.cssRules) walk(rule.cssRules);
    }
  }

  function swap() {
    for (const sheet of document.styleSheets) {
      if (seen.has(sheet) || sheet.ownerNode === base) continue;
      let rules;
      try { rules = sheet.cssRules; } catch (e) { continue; } // cross-origin (Google Fonts)
      if (!rules) continue;
      seen.add(sheet);
      walk(rules);
    }
  }

  swap();
  document.addEventListener('DOMContentLoaded', swap);
  window.addEventListener('load', swap);
  // Stylesheets that finish loading later (or <style> added by a tool) fire a load event.
  document.addEventListener('load', (e) => {
    if (e.target && (e.target.tagName === 'LINK' || e.target.tagName === 'STYLE')) swap();
  }, true);
})();
