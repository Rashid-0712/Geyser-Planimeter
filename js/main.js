(function (global) {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const GP = global.GeyserPlanimeter;
    if (!GP || !GP.Game) {
      throw new Error("GeyserPlanimeter modules failed to load.");
    }

    const game = new GP.Game();
    GP.instance = game;
    game.init();
  });
})(window);
