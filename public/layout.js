(function () {
  const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
  /** New height for the picture area after dragging the line above the chat by dy pixels (down is positive). */
  function dragStage(start, dy, bounds) { return Math.round(clamp(start + dy, bounds.min, bounds.max)); }
  /** New share of the row given to Pip's screen (0.5 is equal) after dragging the line between the panes by dx pixels; left is negative and makes his screen larger. */
  function dragShare(start, dx, stageHeight) { return clamp(start - dx / (3.2 * Math.max(stageHeight, 1)), 0.3, 0.7); }
  /** Each pane's height as a multiple of the stage height. Both keep their 8:5 shape and together always add up to two. */
  function paneHeights(share) { const desk = share * 2; return { web: 2 - desk, desk }; }
  window.pipLayout = { clamp, dragStage, dragShare, paneHeights };
})();
