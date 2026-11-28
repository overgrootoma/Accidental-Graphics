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
   Add ?guide to the URL to see the guide again as a first-time visitor. */
(function () {
  'use strict';

  const PREFIX = 'ag-guide:';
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
    card.className = 'ag-guide';
    card.hidden = true;
    card.setAttribute('role', 'status');
    const title = document.createElement('strong');
    title.className = 'ag-guide__title';
    const text = document.createElement('span');
    text.className = 'ag-guide__text';
    const row = document.createElement('div');
    row.className = 'ag-guide__actions';
    card.append(title, text, row);
    if (stage) stage.appendChild(card);

    function setPulse(el) {
      if (pulsing === el) return;
      if (pulsing) pulsing.classList.remove('ag-guide-pulse');
      pulsing = el || null;
      if (pulsing) pulsing.classList.add('ag-guide-pulse');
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
          button.className = 'ag-guide__button' + (action.primary ? ' is-primary' : '');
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

  window.AGGuide = { create };
})();
