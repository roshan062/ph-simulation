/* pH Basics Recreation — now with faucet animation, rank mini-game, and session recording */
(() => {
    const $ = sel => document.querySelector(sel);
    const $$ = sel => Array.from(document.querySelectorAll(sel));

    // -------------------- Constants
    const Kw = 1e-14;           // at 25°C
    const V_MAX = 1.00;         // L
    const INITIAL_VOL = 0.50;   // L
    const RECORD_KEY = 'phsim_recording_v1';

    const LIQUIDS = [
        { id: 'battery-acid', name: 'Battery Acid', pH: 1.0 },
        { id: 'vomit', name: 'Vomit', pH: 2.0 },
        { id: 'soda', name: 'Soda Pop', pH: 2.5 },
        { id: 'oj', name: 'Orange Juice', pH: 3.5 },
        { id: 'coffee', name: 'Coffee', pH: 5.0 },
        { id: 'soup', name: 'Chicken Soup', pH: 5.8 },
        { id: 'milk', name: 'Milk', pH: 6.5 },
        { id: 'water', name: 'Water', pH: 7.0 },
        { id: 'blood', name: 'Blood', pH: 7.4 },
        { id: 'spit', name: 'Spit', pH: 7.4 },
        { id: 'soap', name: 'Hand Soap', pH: 10.0 },
        { id: 'drain', name: 'Drain Cleaner', pH: 13.0 }
    ];

    // -------------------- State
    let V = INITIAL_VOL;           // L
    let Nnet = 0;                  // mol (H3O+ - OH-)
    let currentLiquid = LIQUIDS.find(l => l.id === 'water');

    // recording
    let recording = null;          // {start: ms, events:[{t,type,payload}]}
    let replayTimer = null;

    // -------------------- DOM refs
    const phEl = $('#phValue');
    const volEl = $('#volValue');
    const hEl = $('#hValue');
    const ohEl = $('#ohValue');
    const marker = $('#phMarker');
    const fill = $('#liquidFill');
    const color = $('#liquidColor');
    const paperStrip = $('#paperStrip');
    const probeReadout = $('#probeReadout');
    const faucet = $('#faucet');
    const stream = $('#waterStream');

    // Helpers
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const log10 = x => Math.log10 ? Math.log10(x) : Math.log(x) / Math.LN10;
    const fmtPh = x => (isFinite(x) ? x.toFixed(2) : '—');
    const fmtSci = x => {
        if (!isFinite(x) || x <= 0) return '—';
        const e = Math.floor(log10(x));
        const m = x / Math.pow(10, e);
        return `${m.toFixed(1)}e${e}`;
    };

    // -------------------- Chemistry
    function solveEquilibrium() {
        if (V <= 0) { return { H: 1e-7, OH: 1e-7, pH: 7 }; }
        const C = Nnet / V; // mol/L net
        let H, OH;
        if (Math.abs(C) < 1e-16) {
            H = Math.sqrt(Kw); OH = H;
        } else if (C > 0) {
            H = (C + Math.sqrt(C * C + 4 * Kw)) / 2;
            OH = Kw / H;
        } else {
            const B = -C;
            OH = (B + Math.sqrt(B * B + 4 * Kw)) / 2;
            H = Kw / OH;
        }
        const pH = -log10(H);
        return { H, OH, pH };
    }

    function phToColor(pH) {
        const x = clamp(pH, 0, 14) / 14;
        const hue = 340 - 280 * x;
        return `linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02)),
            hsl(${hue}deg 85% 45%)`;
    }

    function toBar(x) {
        const t = clamp((log10(x) + 14) / 14, 0, 1);
        return (2 + 96 * t).toFixed(1) + '%';
    }

    // -------------------- State transitions (+ recording hooks)
    function resetTo(liquid) {
        V = INITIAL_VOL;
        currentLiquid = liquid;
        const H = Math.pow(10, -liquid.pH);
        const OH = Kw / H;
        const C = H - OH;
        Nnet = C * V;
        updateUI();
        resetTools();
        recEvent('select', { id: liquid.id });
    }

    function addSolution(pH, dV) {
        if (dV <= 0) return;
        const free = V_MAX - V;
        const add = Math.min(free, dV);
        if (add <= 1e-9) return;
        const H = Math.pow(10, -pH);
        const OH = Kw / H;
        const C = H - OH;
        Nnet += C * add;
        V += add;
        updateUI();
        recEvent('addSolution', { pH, dV: add });
    }

    function addWater(dV) {
        if (dV <= 0) return;
        const free = V_MAX - V;
        const add = Math.min(free, dV);
        if (add <= 1e-9) return;
        V += add;
        updateUI();
        animateFaucetPour(add);
        recEvent('addWater', { dV: add });
    }

    // -------------------- UI updates
    function updateUI() {
        const { H, OH, pH } = solveEquilibrium();

        phEl.textContent = fmtPh(pH);
        volEl.textContent = V.toFixed(2) + ' L';
        hEl.textContent = fmtSci(H);
        ohEl.textContent = fmtSci(OH);

        const maxHeight = 240;
        const h = clamp(V / V_MAX, 0, 1) * maxHeight;
        fill.style.height = (h | 0) + 'px';

        const col = phToColor(pH);
        color.style.background = col;

        const percent = clamp(pH / 14, 0, 1) * 100;
        marker.style.left = percent + '%';

        $('#hBar').style.width = toBar(H);
        $('#ohBar').style.width = toBar(OH);

        probeUpdateReadout();
        paperUpdateColor();
    }

    // -------------------- Tools (probe + pH paper)
    function isPointInLiquid(x, y) {
        const liquid = $('#liquidFill').getBoundingClientRect();
        return (x >= liquid.left && x <= liquid.right && y >= liquid.top && y <= liquid.bottom);
    }

    function isPaperInLiquid() {
        const strip = $('#phPaper').getBoundingClientRect();
        const tipX = strip.left + strip.width * 0.5;
        const tipY = strip.bottom - 8;
        return isPointInLiquid(tipX, tipY);
    }

    function paperUpdateColor() {
        if (isPaperInLiquid()) {
            const { pH } = solveEquilibrium();
            const col = phToColor(pH);
            paperStrip.classList.add('wet');
            paperStrip.style.background = col;
        } else {
            paperStrip.classList.remove('wet');
            paperStrip.style.background = '';
        }
    }

    function probeUpdateReadout() {
        const probe = $('#probe').getBoundingClientRect();
        const tipX = probe.left + probe.width * 0.28;
        const tipY = probe.top + probe.height * 0.70;
        if (isPointInLiquid(tipX, tipY)) {
            const { pH } = solveEquilibrium();
            probeReadout.textContent = fmtPh(pH);
        } else {
            probeReadout.textContent = '—';
        }
    }

    // -------------------- Faucet animation
    function animateFaucetPour(dV) {
        // visual duration proportional to volume: 0.01 L ~ 350ms, 0.10 L ~ 900ms
        const ms = clamp(300 + (dV * 6000), 250, 1200);
        faucet.classList.add('faucet-pouring');
        // set stream height so it reaches the current liquid surface
        const beaker = $('#beaker').getBoundingClientRect();
        const liquid = $('#liquidFill').getBoundingClientRect();
        const fromTop = (liquid.top - (faucet.getBoundingClientRect().top + 32));
        stream.style.height = Math.max(0, fromTop) + 'px';

        // pulse the stream visible
        stream.style.transition = 'height .12s ease, opacity .12s ease';
        stream.style.opacity = '1';

        setTimeout(() => {
            stream.style.opacity = '0';
            faucet.classList.remove('faucet-pouring');
        }, ms);
    }

    // -------------------- Dragging (probe & paper)
    let drag = null;
    function enableDrag(el) {
        el.addEventListener('pointerdown', ev => {
            el.setPointerCapture(ev.pointerId);
            const r = el.getBoundingClientRect();
            drag = { el, dx: ev.clientX - r.left, dy: ev.clientY - r.top };
        });
        el.addEventListener('pointermove', ev => {
            if (!drag || drag.el !== el) return;
            const stage = $('#beaker').getBoundingClientRect();
            const nx = ev.clientX - stage.left - drag.dx;
            const ny = ev.clientY - stage.top - drag.dy;
            el.style.left = clamp(nx, -20, stage.width - 60) + 'px';
            el.style.top = clamp(ny, -20, stage.height - 60) + 'px';
            if (el.id === 'probe') probeUpdateReadout();
            if (el.id === 'phPaper') paperUpdateColor();
        });
        el.addEventListener('pointerup', ev => {
            if (!drag) return;
            el.releasePointerCapture(ev.pointerId);
            drag = null;
            if (el.id === 'probe') probeUpdateReadout();
            if (el.id === 'phPaper') paperUpdateColor();
        });
    }

    function resetTools() {
        $('#probe').style.left = '10px';
        $('#probe').style.top = '20px';
        $('#phPaper').style.right = '6px';
        $('#phPaper').style.top = '24px';
        $('#phPaper').style.left = '';
        probeReadout.textContent = '—';
        paperStrip.classList.remove('wet');
        paperStrip.style.background = '';
    }

    // -------------------- Mini-game: Rank liquids
    const rankModal = $('#rankModal');
    const rankList = $('#rankList');
    const rankResult = $('#rankResult');

    function openRankModal() {
        buildRankList();
        rankResult.textContent = '';
        rankResult.className = 'result tiny';
        rankModal.classList.remove('hidden');
    }
    function closeRankModal() { rankModal.classList.add('hidden'); }

    function buildRankList() {
        // random subset of 8 items for variety
        const pool = LIQUIDS.slice();
        shuffle(pool);
        const items = pool.slice(0, 8).map(l => ({ ...l })).sort(() => Math.random() - 0.5);

        rankList.innerHTML = '';
        items.forEach(liq => {
            const li = document.createElement('li');
            li.className = 'rank-item';
            li.draggable = true;
            li.dataset.id = liq.id;
            li.innerHTML = `
        <div class="handle">⋮⋮</div>
        <div class="name">${liq.name}</div>
        <div class="ph">(pH ?)</div>
      `;
            rankList.appendChild(li);
        });
        enableListDrag(rankList);
    }

    function enableListDrag(list) {
        let dragging = null;
        list.querySelectorAll('.rank-item').forEach(item => {
            item.addEventListener('dragstart', e => {
                dragging = item;
                item.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
            });
            item.addEventListener('dragend', () => {
                if (dragging) { dragging.classList.remove('dragging'); dragging = null; }
            });
        });
        list.addEventListener('dragover', e => {
            e.preventDefault();
            const after = getDragAfterElement(list, e.clientY);
            const draggingEl = list.querySelector('.dragging');
            if (!draggingEl) return;
            if (after == null) list.appendChild(draggingEl);
            else list.insertBefore(draggingEl, after);
        });
    }

    function getDragAfterElement(container, y) {
        const els = [...container.querySelectorAll('.rank-item:not(.dragging)')];
        return els.reduce((closest, child) => {
            const box = child.getBoundingClientRect();
            const offset = y - (box.top + box.height / 2);
            if (offset < 0 && offset > closest.offset) {
                return { offset, element: child };
            } else {
                return closest;
            }
        }, { offset: Number.NEGATIVE_INFINITY }).element;
    }

    function checkRanking() {
        // read order
        const ids = [...rankList.querySelectorAll('.rank-item')].map(li => li.dataset.id);
        // map to pH
        const map = Object.fromEntries(LIQUIDS.map(l => [l.id, l.pH]));
        const phs = ids.map(id => map[id]);

        // correct order is ascending pH
        const sorted = [...phs].sort((a, b) => a - b);
        const correct = phs.every((v, i) => v === sorted[i]);

        // decorate answer & reveal pH
        rankList.querySelectorAll('.rank-item').forEach((li, i) => {
            const p = map[li.dataset.id];
            li.querySelector('.ph').textContent = `(pH ${p})`;
            li.style.borderColor = correct ? '#10b981' : '#f59e0b';
        });

        rankResult.textContent = correct ? 'Perfect! Lowest pH to highest pH — nailed it.' :
            'Not quite. Hint: acids (lower pH) should be higher up; bases (higher pH) toward the bottom.';
        rankResult.className = `result tiny ${correct ? 'ok' : 'bad'}`;
    }

    function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[arr[i], arr[j]] = [arr[j], arr[i]]; } }

    // -------------------- Recording & Replay
    function recStart() {
        recording = { start: performance.now(), events: [] };
        $('#recStartBtn').disabled = true;
        $('#recStopBtn').disabled = false;
        $('#recPlayBtn').disabled = true;
        $('#recClearBtn').disabled = false;
    }
    function recStop() {
        if (!recording) return;
        localStorage.setItem(RECORD_KEY, JSON.stringify(recording));
        recording = null;
        $('#recStartBtn').disabled = false;
        $('#recStopBtn').disabled = true;
        $('#recPlayBtn').disabled = false;
        $('#recClearBtn').disabled = false;
    }
    function recClear() {
        localStorage.removeItem(RECORD_KEY);
        $('#recPlayBtn').disabled = true;
        $('#recClearBtn').disabled = true;
    }
    function recEvent(type, payload) {
        if (!recording) return;
        recording.events.push({ t: performance.now() - recording.start, type, payload });
    }

    function recPlay() {
        const raw = localStorage.getItem(RECORD_KEY);
        if (!raw) return;
        try {
            const data = JSON.parse(raw);
            if (!Array.isArray(data.events)) return;

            // reset to water to have a known baseline
            resetTo(LIQUIDS.find(l => l.id === 'water'));

            // schedule events
            clearTimeout(replayTimer);
            let last = 0;
            data.events.forEach(evt => {
                const dt = Math.max(0, (evt.t - last));
                last = evt.t;
                replayTimer = setTimeout(() => applyEvent(evt), evt.t);
            });
        } catch (e) { console.warn('Replay parse error', e); }
    }

    function applyEvent(evt) {
        switch (evt.type) {
            case 'select': {
                const liq = LIQUIDS.find(l => l.id === evt.payload.id);
                if (liq) { resetTo(liq); $('#liquidSelect').value = liq.id; }
                break;
            }
            case 'addSolution': {
                addSolution(evt.payload.pH, evt.payload.dV);
                break;
            }
            case 'addWater': {
                addWater(evt.payload.dV);
                break;
            }
            default: break;
        }
    }

    function refreshRecordingButtons() {
        const has = !!localStorage.getItem(RECORD_KEY);
        $('#recPlayBtn').disabled = !has;
        $('#recClearBtn').disabled = !has;
        $('#recStopBtn').disabled = true;
    }

    // -------------------- Init & wiring
    function initSelector() {
        const sel = $('#liquidSelect');
        sel.innerHTML = LIQUIDS
            .map(liq => `<option value="${liq.id}">${liq.name} (pH ${liq.pH})</option>`)
            .join('');
        sel.value = currentLiquid.id;
        sel.addEventListener('change', e => {
            const liq = LIQUIDS.find(l => l.id === e.target.value);
            resetTo(liq);
        });
    }

    function initButtons() {
        $('#resetBtn').addEventListener('click', () => resetTo(currentLiquid));
        $$('.add-sel').forEach(btn => {
            btn.addEventListener('click', () => {
                const dV = parseFloat(btn.dataset.add);
                addSolution(currentLiquid.pH, dV);
            });
        });
        $$('.add-water').forEach(btn => {
            btn.addEventListener('click', () => {
                const dV = parseFloat(btn.dataset.water);
                addWater(dV);
            });
        });

        // extras
        $('#playGameBtn').addEventListener('click', openRankModal);
        $('#rankCloseBtn').addEventListener('click', closeRankModal);
        $('#rankCheckBtn').addEventListener('click', checkRanking);
        $('#rankShuffleBtn').addEventListener('click', buildRankList);

        $('#recStartBtn').addEventListener('click', recStart);
        $('#recStopBtn').addEventListener('click', recStop);
        $('#recPlayBtn').addEventListener('click', recPlay);
        $('#recClearBtn').addEventListener('click', recClear);
    }

    let dragTool = null;
    function enableDrag(el) {
        el.addEventListener('pointerdown', ev => {
            el.setPointerCapture(ev.pointerId);
            const r = el.getBoundingClientRect();
            dragTool = { el, dx: ev.clientX - r.left, dy: ev.clientY - r.top };
        });
        el.addEventListener('pointermove', ev => {
            if (!dragTool || dragTool.el !== el) return;
            const stage = $('#beaker').getBoundingClientRect();
            const nx = ev.clientX - stage.left - dragTool.dx;
            const ny = ev.clientY - stage.top - dragTool.dy;
            el.style.left = clamp(nx, -20, stage.width - 60) + 'px';
            el.style.top = clamp(ny, -20, stage.height - 60) + 'px';
            if (el.id === 'probe') probeUpdateReadout();
            if (el.id === 'phPaper') paperUpdateColor();
        });
        el.addEventListener('pointerup', ev => {
            if (!dragTool) return;
            el.releasePointerCapture(ev.pointerId);
            dragTool = null;
            if (el.id === 'probe') probeUpdateReadout();
            if (el.id === 'phPaper') paperUpdateColor();
        });
    }

    function init() {
        initSelector();
        initButtons();
        enableDrag($('#probe'));
        enableDrag($('#phPaper'));
        resetTo(currentLiquid);
        refreshRecordingButtons();
    }

    document.addEventListener('DOMContentLoaded', init);
})();
