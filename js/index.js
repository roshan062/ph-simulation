/* pH Basics Recreation — core model + UI
   Model: keep net strong-acid/base equivalents N_net (mol), total volume V (L).
   Given C = N_net / V, solve with Kw to get [H+] and [OH-].
*/
(() => {
    const $ = sel => document.querySelector(sel);
    const $$ = sel => Array.from(document.querySelectorAll(sel));

    // Constants
    const Kw = 1e-14;                   // at 25°C
    const V_MAX = 1.00;                 // L
    const INITIAL_VOL = 0.50;           // L

    // Classroom-typical pH values for a PhET-like set (approx)
    // Used for educational simulation (not lab-precise).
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

    // State
    let V = INITIAL_VOL;    // current total volume (L)
    let Nnet = 0;           // net mol H3O+ minus OH- (mol), positive => acidic
    let currentLiquid = LIQUIDS.find(l => l.id === 'water'); // default to water

    // DOM refs
    const phEl = $('#phValue');
    const volEl = $('#volValue');
    const hEl = $('#hValue');
    const ohEl = $('#ohValue');
    const marker = $('#phMarker');
    const fill = $('#liquidFill');
    const color = $('#liquidColor');
    const paperStrip = $('#paperStrip');
    const probeReadout = $('#probeReadout');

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

    // Calculate [H+], [OH-], pH from current state
    function solveEquilibrium() {
        if (V <= 0) { return { H: 1e-7, OH: 1e-7, pH: 7 }; }
        const C = Nnet / V;   // molarity equivalents
        let H, OH;
        if (Math.abs(C) < 1e-16) {
            H = Math.sqrt(Kw);
            OH = H;
        } else if (C > 0) {
            // net acid: H satisfies H^2 - C*H - Kw = 0
            H = (C + Math.sqrt(C * C + 4 * Kw)) / 2;
            OH = Kw / H;
        } else {
            const B = -C;
            // net base: OH satisfies OH^2 - B*OH - Kw = 0
            OH = (B + Math.sqrt(B * B + 4 * Kw)) / 2;
            H = Kw / OH;
        }
        const pH = -log10(H);
        return { H, OH, pH };
    }

    // Map pH to a universal-indicator-like color (approx)
    function phToColor(pH) {
        const x = clamp(pH, 0, 14) / 14; // 0..1
        // HSV-ish gradient: 0->red, ~0.5->green/cyan, 1->violet
        const hue = 340 - 280 * x;
        return `linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02)),
            hsl(${hue}deg 85% 45%)`;
    }

    // For bars: compress range using log scale 1e-14..1
    function toBar(x) {
        const t = clamp((log10(x) + 14) / 14, 0, 1);
        return (2 + 96 * t).toFixed(1) + '%'; // 2–98%
    }

    // When switching liquids, reset to 0.50 L of that liquid
    function resetTo(liquid) {
        V = INITIAL_VOL;
        currentLiquid = liquid;
        // Net equivalents for this solution at its pH:
        const H = Math.pow(10, -liquid.pH);
        const OH = Kw / H;
        const C = H - OH;           // mol/L
        Nnet = C * V;               // mol
        updateUI();
        resetTools();
    }

    // Add solution with known pH
    function addSolution(pH, dV) {
        if (dV <= 0) return;
        const free = V_MAX - V;
        const add = Math.min(free, dV);
        if (add <= 1e-9) return;
        const H = Math.pow(10, -pH);
        const OH = Kw / H;
        const C = H - OH;           // mol/L
        Nnet += C * add;            // mol
        V += add;                   // L
        updateUI();
    }

    // Add pure water: contributes equal H and OH (no change to Nnet), only dilutes
    function addWater(dV) {
        if (dV <= 0) return;
        const free = V_MAX - V;
        const add = Math.min(free, dV);
        if (add <= 1e-9) return;
        V += add;
        updateUI();
    }

    // ---- pH Paper logic (dry by default; only colors when dipped) ----
    function isPointInLiquid(x, y) {
        const liquid = $('#liquidFill').getBoundingClientRect();
        return (x >= liquid.left && x <= liquid.right && y >= liquid.top && y <= liquid.bottom);
    }

    function isPaperInLiquid() {
        const strip = $('#phPaper').getBoundingClientRect();
        // sample the bottom-center point of the strip (requires a bit submerged)
        const tipX = strip.left + strip.width * 0.5;
        const tipY = strip.bottom - 8; // feels better than -0 for visual dip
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
            paperStrip.style.background = ''; // back to CSS default (dry)
        }
    }

    // Probe readout updates only when the probe tip is in liquid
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

    function updateUI() {
        const { H, OH, pH } = solveEquilibrium();

        // Top readouts
        phEl.textContent = fmtPh(pH);
        volEl.textContent = V.toFixed(2) + ' L';
        hEl.textContent = fmtSci(H);
        ohEl.textContent = fmtSci(OH);

        // Fill height animation
        const maxHeight = 240; // px
        const h = clamp(V / V_MAX, 0, 1) * maxHeight;
        fill.style.height = (h | 0) + 'px';

        // Beaker liquid color
        const col = phToColor(pH);
        color.style.background = col;

        // pH scale marker (0..14 mapped to 0..100%)
        const percent = clamp(pH / 14, 0, 1) * 100;
        marker.style.left = percent + '%';

        // Ion bars
        $('#hBar').style.width = toBar(H);
        $('#ohBar').style.width = toBar(OH);

        // Live tool updates
        probeUpdateReadout();
        paperUpdateColor(); // if dipped, keep pH paper synced with current pH
    }

    // Populate selector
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

    // Add button listeners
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
    }

    // Dragging tools
    let drag = null;
    function enableDrag(el) {
        el.addEventListener('pointerdown', ev => {
            el.setPointerCapture(ev.pointerId);
            const r = el.getBoundingClientRect();
            drag = {
                el,
                dx: ev.clientX - r.left,
                dy: ev.clientY - r.top
            };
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
        // Return tools to docked positions & dry paper
        $('#probe').style.left = '10px';
        $('#probe').style.top = '20px';
        $('#phPaper').style.right = '6px';
        $('#phPaper').style.top = '24px';
        $('#phPaper').style.left = ''; // ensure right/top positioning wins
        probeReadout.textContent = '—';
        paperStrip.classList.remove('wet');
        paperStrip.style.background = '';
    }

    // function openFullscreen() {
    //     const elem = document.documentElement; // whole page
    //     if (elem.requestFullscreen) {
    //         elem.requestFullscreen();
    //     } else if (elem.mozRequestFullScreen) { // Firefox
    //         elem.mozRequestFullScreen();
    //     } else if (elem.webkitRequestFullscreen) { // Chrome, Safari, Opera
    //         elem.webkitRequestFullscreen();
    //     } else if (elem.msRequestFullscreen) { // IE/Edge
    //         elem.msRequestFullscreen();
    //     }
    // }

    function init() {
        initSelector();
        initButtons();
        enableDrag($('#probe'));
        enableDrag($('#phPaper'));
        resetTo(currentLiquid);


        // openFullscreen();
    }

    // boot
    document.addEventListener('DOMContentLoaded', init);
})();
