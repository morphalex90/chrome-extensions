(() => {
  "use strict";

  let enabled = true;
  let blockedCount = 0;

  // Sponsored text appears in different languages on Facebook
  const SPONSORED_LABELS = [
    "Sponsored",
    "Sponsorisé",
    "Gesponsert",
    "Sponsorizzato",
    "Patrocinado",
    "Sponsorlu",
    "Bersponsor",
    "Được tài trợ",
    "Реклама",
    "広告",
    "赞助内容",
    "贊助",
  ];

  // Labels for Stories and Reels sections
  const STORIES_REELS_LABELS = [
    "Stories",
    "Reels",
    "Reels and short videos",
    "Stories et Reels",
    "Storie",
    "Historias",
    "Reels e vídeos curtos",
  ];

  // CSS selectors for known ad containers on Facebook
  const AD_SELECTORS = [
    '[data-testid="fbfeed_story"]:has(a[href*="ads/about"])',
    '[data-testid="fbfeed_story"]:has(a[aria-label="Sponsored"])',
  ];

  // Load saved state
  chrome.storage.local.get(["enabled", "blockedCount"], (result) => {
    if (result.enabled !== undefined) enabled = result.enabled;
    if (result.blockedCount !== undefined) blockedCount = result.blockedCount;
  });

  // Listen for toggle messages from the popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "toggle") {
      enabled = message.enabled;
      if (enabled) {
        scanAndBlock();
      } else {
        restoreHidden();
      }
      sendResponse({ success: true });
    }
    if (message.type === "getCount") {
      sendResponse({ count: blockedCount });
    }
  });

  /**
   * Check if an element contains sponsored/ad indicators.
   */
  function isSponsoredPost(element) {
    // Method 1: Check for "Sponsored" link text
    // Facebook renders "Sponsored" using individual <span> elements or
    // an anchor with specific attributes to make it harder to detect.
    const links = element.querySelectorAll('a[href*="ads/about"], a[href*="/ads/"], a[role="link"]');
    for (const link of links) {
      const text = link.textContent.trim();
      if (SPONSORED_LABELS.some((label) => text === label)) {
        return true;
      }
    }

    // Method 2: Check for "Sponsored" rendered as individual character spans
    // Facebook sometimes splits "Sponsored" across multiple span elements
    const spans = element.querySelectorAll("span");
    for (const span of spans) {
      // Only check leaf-level spans that might reconstruct "Sponsored"
      if (span.children.length > 0 && span.children.length <= 15) {
        const reconstructed = Array.from(span.children)
          .map((child) => child.textContent)
          .join("");
        if (SPONSORED_LABELS.some((label) => reconstructed === label)) {
          return true;
        }
      }
    }

    // Method 3: Check aria-label attributes
    const ariaElements = element.querySelectorAll("[aria-label]");
    for (const el of ariaElements) {
      const label = el.getAttribute("aria-label");
      if (SPONSORED_LABELS.some((l) => label === l)) {
        return true;
      }
    }

    // Method 4: Check use elements referencing ad-related SVG symbols
    const useElements = element.querySelectorAll("use[href], use[xlink\\:href]");
    for (const use of useElements) {
      const href = use.getAttribute("href") || use.getAttribute("xlink:href") || "";
      if (href.includes("sponsor") || href.includes("ads")) {
        return true;
      }
    }

    return false;
  }

  /**
   * Find the top-level feed post container for a given element.
   */
  function findPostContainer(element) {
    let current = element;
    while (current && current !== document.body) {
      // Facebook feed posts typically have role="article"
      if (current.getAttribute("role") === "article") {
        return current;
      }
      // Also check for the feed story wrapper (div with specific data attributes)
      if (
        current.dataset &&
        (current.dataset.pagelet?.startsWith("FeedPage_") ||
          current.dataset.testid === "fbfeed_story")
      ) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  /**
   * Hide an ad element and track the count.
   */
  function hideElement(element) {
    if (element.dataset.adBlocked) return;
    element.dataset.adBlocked = "true";
    element.style.display = "none";
    blockedCount++;
    chrome.storage.local.set({ blockedCount });
  }

  /**
   * Restore all hidden elements (when extension is disabled).
   */
  function restoreHidden() {
    const hidden = document.querySelectorAll("[data-ad-blocked]");
    for (const el of hidden) {
      el.style.display = "";
      delete el.dataset.adBlocked;
    }
  }

  /**
   * Scan the page for sponsored posts and hide them.
   */
  function scanAndBlock() {
    if (!enabled) return;

    // Strategy 1: Scan all role="article" elements (feed posts)
    const articles = document.querySelectorAll('[role="article"]');
    for (const article of articles) {
      if (article.dataset.adBlocked) continue;
      if (isSponsoredPost(article)) {
        hideElement(article);
      }
    }

    // Strategy 2: Use known ad selectors
    for (const selector of AD_SELECTORS) {
      try {
        const elements = document.querySelectorAll(selector);
        for (const el of elements) {
          const container = findPostContainer(el) || el;
          hideElement(container);
        }
      } catch {
        // :has() may not be supported in all browsers
      }
    }

    // Strategy 3: Scan for "Suggested for you" sections and sidebar ads
    const allSpans = document.querySelectorAll("span");
    for (const span of allSpans) {
      const text = span.textContent.trim();
      if (text === "Suggested for you" || text === "Suggested for You") {
        const container = findPostContainer(span);
        if (container) hideElement(container);
      }
    }

    // Strategy 4: Block Stories section
    blockStoriesAndReels();

    // Strategy 5: Block Reels in the feed
    blockReelsPosts();
  }

  /**
   * Block the Stories tray that appears at the top of the feed.
   */
  function blockStoriesAndReels() {
    // Method 1: Find by aria-label on the Stories/Reels container
    const ariaContainers = document.querySelectorAll(
      '[aria-label="Stories"], [aria-label="Reels"], [aria-label="Stories and Reels"]'
    );
    for (const el of ariaContainers) {
      // Walk up to find the full section wrapper
      let container = el;
      while (container.parentElement && container.parentElement !== document.body) {
        const parent = container.parentElement;
        // Stop at a major landmark or the feed-level wrapper
        if (
          parent.getAttribute("role") === "main" ||
          parent.getAttribute("role") === "feed" ||
          parent.dataset?.pagelet
        ) {
          break;
        }
        container = parent;
      }
      hideElement(container);
    }

    // Method 2: Find by heading text "Stories" or "Reels"
    const headings = document.querySelectorAll('h2, h3, span[dir="auto"]');
    for (const heading of headings) {
      const text = heading.textContent.trim();
      if (STORIES_REELS_LABELS.includes(text)) {
        // Walk up to find a sizeable section container
        let container = heading;
        for (let i = 0; i < 8; i++) {
          if (!container.parentElement || container.parentElement === document.body) break;
          container = container.parentElement;
          // A stories/reels tray is typically wide — stop when we find a large container
          if (container.offsetWidth > 500 && container.offsetHeight > 150) break;
        }
        hideElement(container);
      }
    }

    // Method 3: Target links to /stories/ and /reel/ in a carousel-like container
    const storyLinks = document.querySelectorAll(
      'a[href*="/stories/"], a[href*="/reel/"]'
    );
    for (const link of storyLinks) {
      // Find the scrollable tray parent (horizontal carousel)
      let container = link;
      for (let i = 0; i < 10; i++) {
        if (!container.parentElement || container.parentElement === document.body) break;
        container = container.parentElement;
        const style = window.getComputedStyle(container);
        // Stories/Reels trays use horizontal scroll
        if (
          (style.overflowX === "auto" || style.overflowX === "scroll" || style.overflowX === "hidden") &&
          container.offsetWidth > 400
        ) {
          // Go one more level up to get the full section with the header
          if (container.parentElement && container.parentElement !== document.body) {
            container = container.parentElement;
          }
          break;
        }
      }
      hideElement(container);
    }
  }

  /**
   * Block Reels that appear as posts in the feed (video player cards).
   */
  function blockReelsPosts() {
    // Reels in the feed typically link to /reel/ URLs
    const reelLinks = document.querySelectorAll('a[href*="/reel/"]');
    for (const link of reelLinks) {
      const article = findPostContainer(link);
      if (article) {
        hideElement(article);
      }
    }

    // Also catch the "Reels and short videos" feed section
    const allElements = document.querySelectorAll('[data-pagelet*="Reels"], [data-pagelet*="Stories"]');
    for (const el of allElements) {
      hideElement(el);
    }
  }

  // Use MutationObserver to detect new content loaded via infinite scroll
  const observer = new MutationObserver((mutations) => {
    if (!enabled) return;

    let shouldScan = false;
    for (const mutation of mutations) {
      if (mutation.addedNodes.length > 0) {
        shouldScan = true;
        break;
      }
    }
    if (shouldScan) {
      // Debounce scanning to avoid excessive DOM queries
      clearTimeout(observer._timer);
      observer._timer = setTimeout(scanAndBlock, 300);
    }
  });

  // Start observing
  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  // Initial scan
  scanAndBlock();

  // Re-scan periodically as Facebook lazy-loads content
  setInterval(() => {
    if (enabled) scanAndBlock();
  }, 3000);
})();
