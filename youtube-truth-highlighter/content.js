(() => {
  "use strict";

  const KEYWORD = "the truth";

  console.log("[YT Truth] Extension loaded.");

  function scanVideos() {
    // YouTube renders video previews as ytd-rich-item-renderer (home)
    // and ytd-video-renderer (search/sidebar)
    const videoElements = document.querySelectorAll(
      "ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer"
    );

    for (const video of videoElements) {
      if (video.dataset.truthScanned) continue;

      // Title is inside an h3 within the video renderer
      const titleEl = video.querySelector("h3");
      if (!titleEl || !titleEl.textContent.trim()) continue;

      video.dataset.truthScanned = "true";
      const title = titleEl.textContent.trim().toLowerCase();
      if (title.includes(KEYWORD)) {
        video.style.position = "relative";
        const overlay = document.createElement("div");
        overlay.style.cssText = "position:absolute;inset:0;background:rgba(255,0,0,0.15);border-radius:12px;pointer-events:none;z-index:1;";
        video.prepend(overlay);
      }
    }
  }

  // Initial scan
  scanVideos();

  // Re-scan when YouTube loads new content (infinite scroll, navigation)
  const observer = new MutationObserver(() => {
    scanVideos();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
