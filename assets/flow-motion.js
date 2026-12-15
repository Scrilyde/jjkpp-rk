(() => {
  const view = document.getElementById('view');
  const motion = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let activeCard, pointer, frame = null, grid = null;

  const nearbyCards = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (grid && target.parentElement === grid) target.toggleAttribute('data-flow-near', isIntersecting);
    }
  }, { rootMargin: '320px' }) : null;

  function resetTilt() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    pointer = null;
    if (!activeCard) return;
    activeCard.style.removeProperty('--flow-tilt-x');
    activeCard.style.removeProperty('--flow-tilt-y');
    activeCard = null;
  }

  function applyTilt() {
    frame = null;
    if (!activeCard?.isConnected) return resetTilt();
    const bounds = activeCard.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const horizontal = (pointer.clientX - bounds.left) / bounds.width * 2 - 1;
    const vertical = (pointer.clientY - bounds.top) / bounds.height * 2 - 1;
    const tilt = axis => `${Math.max(-5, Math.min(5, axis * 5)).toFixed(2)}deg`;
    activeCard.style.setProperty('--flow-tilt-x', tilt(-vertical));
    activeCard.style.setProperty('--flow-tilt-y', tilt(horizontal));
  }

  function trackGrid() {
    if (activeCard && !activeCard.isConnected) resetTilt();
    if (!nearbyCards) return;
    const nextGrid = motion.matches ? view.querySelector('.results-body > .cards') : null;
    if (nextGrid === grid) return;
    resetTilt();
    nearbyCards.disconnect();
    nearbyCards.takeRecords();
    if (grid) {
      grid.removeAttribute('data-flow-windowed');
      for (const card of grid.children) card.removeAttribute('data-flow-near');
    }
    grid = nextGrid;
    if (!grid) return;
    grid.setAttribute('data-flow-windowed', '');
    for (const card of grid.children) nearbyCards.observe(card);
  }

  view.addEventListener('pointermove', event => {
    if (!motion.matches || event.pointerType !== 'mouse') return;
    const card = event.target.closest('.cards .card.illustrated');
    if (card !== activeCard) resetTilt();
    if (!card) return;
    activeCard = card;
    pointer = event;
    if (frame === null) frame = requestAnimationFrame(applyTilt);
  }, { passive: true });

  view.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && activeCard?.contains(event.target) && !activeCard.contains(event.relatedTarget)) resetTilt();
  });
  view.addEventListener('pointercancel', resetTilt);
  window.addEventListener('blur', resetTilt);
  const syncMotion = () => { resetTilt(); trackGrid(); };
  if (motion.addEventListener) motion.addEventListener('change', syncMotion);
  else motion.addListener(syncMotion);
  new MutationObserver(trackGrid).observe(view, { childList: true, subtree: true });
  trackGrid();
})();
