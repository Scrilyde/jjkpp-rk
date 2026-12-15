(() => {
  const view = document.getElementById('view');
  const motion = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let activeCard;

  function resetTilt() {
    if (!activeCard) return;
    activeCard.style.removeProperty('--flow-tilt-x');
    activeCard.style.removeProperty('--flow-tilt-y');
    activeCard = null;
  }

  view.addEventListener('pointermove', event => {
    if (!motion.matches || event.pointerType !== 'mouse') return;
    const card = event.target.closest('.cards .card.illustrated');
    if (card !== activeCard) resetTilt();
    if (!card) return;

    const bounds = card.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const horizontal = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    const vertical = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    const tilt = axis => `${Math.max(-5, Math.min(5, axis * 5)).toFixed(2)}deg`;
    activeCard = card;
    card.style.setProperty('--flow-tilt-x', tilt(-vertical));
    card.style.setProperty('--flow-tilt-y', tilt(horizontal));
  }, { passive: true });

  view.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && activeCard?.contains(event.target) && !activeCard.contains(event.relatedTarget)) resetTilt();
  });
  view.addEventListener('pointercancel', resetTilt);
  window.addEventListener('blur', resetTilt);
  if (motion.addEventListener) motion.addEventListener('change', resetTilt);
  else motion.addListener(resetTilt);
})();
