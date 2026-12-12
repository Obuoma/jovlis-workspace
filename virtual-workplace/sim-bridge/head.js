/* JOVLIS Lab bridge, part 1 (runs before the original workspace code).
   The Lab page (same origin) sets window.__JOVLIS_SIM_BRIDGE__ before it loads this page in a frame and keeps a copy in
   sessionStorage. Here we only read it, pick the storage prefix for this learner and set the theme early to avoid a flash. */
(function () {
  var B = null;
  try { if (window.parent !== window && window.parent.__JOVLIS_SIM_BRIDGE__) B = window.parent.__JOVLIS_SIM_BRIDGE__; } catch (e) { /* cross-origin parent */ }
  if (!B) { try { B = JSON.parse(sessionStorage.getItem('jovlis.sim.bridge') || 'null'); } catch (e) { B = null; } }
  window.__JL = B;
  /* Shifts in progress and shift history are kept per learner in this browser, never mixed between accounts. */
  window.JW_KEY_PREFIX = B && B.user ? 'jl:' + String(B.user).replace(/[^a-zA-Z0-9_-]/g, '') + ':' : 'jl:anon:';
  var t = 'light';
  try { t = (window.parent !== window && window.parent.document.documentElement.dataset.theme) || (B && B.theme) || 'light'; } catch (e) { t = (B && B.theme) || 'light'; }
  document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
  document.documentElement.classList.add('jl');
  if (window.parent !== window) document.documentElement.classList.add('jl-embed');
})();
