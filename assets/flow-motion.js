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
    const slot = event.target.closest('.cards .card-slot');
    const card = slot?.firstElementChild;
    if (card !== activeCard) resetTilt();
    if (!card) return;

    const bounds = slot.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const horizontal = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    const vertical = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    const tilt = axis => `${Math.max(-5, Math.min(5, axis * 5)).toFixed(2)}deg`;
    activeCard = card;
    card.style.setProperty('--flow-tilt-x', tilt(-vertical));
    card.style.setProperty('--flow-tilt-y', tilt(horizontal));
  }, { passive: true });

  view.addEventListener('pointerout', event => {
    const slot = activeCard?.parentElement;
    if (event.pointerType === 'mouse' && slot?.contains(event.target) && !slot.contains(event.relatedTarget)) resetTilt();
  });
  view.addEventListener('pointercancel', resetTilt);
  window.addEventListener('blur', resetTilt);
  motion.addEventListener('change', resetTilt);
})();
