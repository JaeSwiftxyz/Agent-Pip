(function () {
  /** How many characters to show now, easing towards what has arrived so a reply flows in rather than appearing in lumps. */
  function advance(shown, target, dtMs) {
    if (!Number.isFinite(target) || target <= shown) return Math.max(0, Math.floor(target) || 0);
    const backlog = target - shown;
    const step = Math.max(1, Math.ceil(backlog * Math.min(Math.max(dtMs || 16, 1), 100) / 140));
    return Math.min(target, shown + step);
  }
  window.pipStream = { advance };
})();
