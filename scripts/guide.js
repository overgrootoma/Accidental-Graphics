/* Accidental Graphics: a light first-run guide for the tools (pair with css/guide.css).

   One hint card in the middle of the canvas stage, with real buttons, while a matching button in
   the panel pulses blue. The tool decides when each step shows; the guide only draws it.

     const guide = AGGuide.create({ id: 'motionstills', stage: document.querySelector('.canvas-stage') });

     guide.show({
       title: 'Import a video clip to start',          // big line (Doto)
       text: 'or try a sample clip',                    // optional small line
       actions: [                                       // optional buttons in the card
         { label: 'Import video', primary: true, onClick: () => fileInput.click() },
         { label: 'Sample clip', onClick: openSamples },
       ],
       pulse: importLabel,                              // optional panel element that pulses
     });
     guide.hide();     // hide the card and stop the pulse (e.g. while something is loading)
     guide.finish();   // guidance is done: remembered per tool, so returning visitors get no pulse
     guide.done        // true once finished (this visit or an earlier one)

   After finish(), show() still draws the card (an empty canvas still needs it) but no element pulses.
   Add ?guide to the URL to see the guide again as a first-time visitor.

   Loading this script also makes every .tool-lede closable (see closableLedes below). */
(function () {
  'use strict';

  const PREFIX = 'ag-onboard:';
  const forceFresh = /[?&]guide\b/.test(location.search);

  function readDone(id) {
    if (forceFresh) return false;
    try { return localStorage.getItem(PREFIX + id) === 'done'; } catch (e) { return false; }
  }

  function writeDone(id) {
    try { localStorage.setItem(PREFIX + id, 'done'); } catch (e) { /* private mode: this visit only */ }
  }

  function create(options) {
    const id = options.id;
    const stage = options.stage;
    let done = readDone(id);
    let pulsing = null;
    let lastKey = '';

    const card = document.createElement('div');
    card.className = 'ag-onboard';
    card.hidden = true;
    card.setAttribute('role', 'status');
    const title = document.createElement('strong');
    title.className = 'ag-onboard__title';
    const text = document.createElement('span');
    text.className = 'ag-onboard__text';
    const row = document.createElement('div');
    row.className = 'ag-onboard__actions';
    card.append(title, text, row);
    if (stage) stage.appendChild(card);

    function setPulse(el) {
      if (pulsing === el) return;
      if (pulsing) pulsing.classList.remove('ag-onboard-pulse');
      pulsing = el || null;
      if (pulsing) pulsing.classList.add('ag-onboard-pulse');
    }

    function show(step) {
      const key = [step.title, step.text, (step.actions || []).map(a => a.label).join('|')].join('/');
      if (key !== lastKey) {
        lastKey = key;
        title.textContent = step.title || '';
        text.textContent = step.text || '';
        text.hidden = !step.text;
        row.replaceChildren();
        (step.actions || []).forEach(action => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'ag-onboard__button' + (action.primary ? ' is-primary' : '');
          button.textContent = action.label;
          button.addEventListener('click', action.onClick);
          row.appendChild(button);
        });
        row.hidden = !row.childElementCount;
        // Replay the entrance for a new step.
        card.classList.remove('is-in');
        void card.offsetWidth;
      }
      card.hidden = false;
      card.classList.add('is-in');
      setPulse(done ? null : step.pulse);
    }

    function hide() {
      card.hidden = true;
      card.classList.remove('is-in');
      setPulse(null);
    }

    function finish() {
      done = true;
      writeDone(id);
      setPulse(null);
    }

    return {
      show, hide, finish,
      get done() { return done; },
      element: card,
    };
  }

  // The one-sentence intro under each tool title (.tool-lede) gets a small × to close it, so the
  // settings get that room. Closed stays closed per tool; ?guide brings it back.
  const LEDE_KEY = 'ag-lede-closed:' + location.pathname.replace(/^.*\/apps\//, '');
  function closableLedes() {
    let closed = false;
    try { closed = !forceFresh && localStorage.getItem(LEDE_KEY) === '1'; } catch (e) { /* ignore */ }
    document.querySelectorAll('.tool-ui .tool-lede').forEach(lede => {
      if (closed) { lede.hidden = true; return; }
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ag-lede-close';
      close.title = 'Hide this intro';
      close.setAttribute('aria-label', 'Hide this intro');
      close.textContent = '\u00d7';
      close.addEventListener('click', () => {
        lede.hidden = true;
        try { localStorage.setItem(LEDE_KEY, '1'); } catch (e) { /* this visit only */ }
      });
      lede.classList.add('ag-lede--closable');
      lede.appendChild(close);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', closableLedes);
  else closableLedes();

  window.AGGuide = { create };
})();
