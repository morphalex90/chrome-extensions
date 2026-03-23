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

  // Strip zero-width/invisible Unicode characters Facebook uses to obfuscate text
  function normalizeText(str) {
    return str.replace(/[\u200B-\u200F\u2060\u2061\u2062\u2063\u2064\uFEFF\u00AD\u034F\u061C\u180E\u2800]/g, "").trim();
  }

  /**
   * Check if an element contains sponsored/ad indicators.
   */
  function isSponsoredPost(element) {
    // Method 1: If the post contains a link to Facebook's ad disclosure, it's an ad
    const adLinks = element.querySelectorAll('a[href*="ads/about"], a[href*="/ads/"]');
    if (adLinks.length > 0) return true;

    // Method 2: Check link text (with zero-width char stripping)
    const links = element.querySelectorAll('a[role="link"]');
    for (const link of links) {
      const text = normalizeText(link.textContent);
      if (SPONSORED_LABELS.some((label) => text === label)) {
        return true;
      }
    }

    // Method 3: Check for "Sponsored" rendered as individual character spans
    // Facebook splits "Sponsored" across multiple nested span elements
    const spans = element.querySelectorAll("span");
    for (const span of spans) {
      // Check direct text content (normalized)
      if (span.children.length === 0) continue;
      if (span.children.length > 15) continue;

      // Reconstruct text from child elements
      const reconstructed = normalizeText(
        Array.from(span.children).map((child) => child.textContent).join("")
      );
      if (SPONSORED_LABELS.some((label) => reconstructed === label)) {
        return true;
      }

      // Also check with deeper nesting — Facebook sometimes nests spans 2-3 levels deep
      const deepText = normalizeText(span.textContent);
      if (
        span.children.length <= 12 &&
        span.querySelector("span") &&
        SPONSORED_LABELS.some((label) => deepText === label)
      ) {
        return true;
      }
    }

    // Method 4: Check aria-label attributes
    const ariaElements = element.querySelectorAll("[aria-label]");
    for (const el of ariaElements) {
      const label = normalizeText(el.getAttribute("aria-label") || "");
      if (SPONSORED_LABELS.some((l) => label === l)) {
        return true;
      }
    }

    // Method 5: Check for ad-related SVG symbol references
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
   * Refuses to hide elements that are too large (likely major layout containers).
   */
  function hideElement(element) {
    if (element.dataset.adBlocked) return;

    // Safety: never hide the main feed, role="main", role="feed", or body-level containers
    const role = element.getAttribute("role");
    if (role === "main" || role === "feed" || role === "navigation") return;
    if (element === document.body || element === document.documentElement) return;

    // Safety: don't hide elements taller than 1500px — likely a feed/layout container
    const rect = element.getBoundingClientRect();
    if (rect.height > 1500) return;

    // Safety: don't hide elements that contain multiple posts (feed wrappers)
    if (element.querySelectorAll('[role="article"]').length > 1) return;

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

    // Debug: search the entire page for "Sponsored" text to understand Facebook's DOM
    const allLinks = document.querySelectorAll("a");
    for (const link of allLinks) {
      const text = normalizeText(link.textContent);
      if (SPONSORED_LABELS.some((label) => text === label)) {
        console.log("[FB Ad Blocker] Found Sponsored link:", link.outerHTML.substring(0, 200));
        const closestArticle = link.closest('[role="article"]');
        console.log("[FB Ad Blocker] Closest article:", closestArticle ? "found" : "NOT found");
        if (closestArticle) {
          console.log("[FB Ad Blocker] Article children:", closestArticle.children.length, "innerHTML length:", closestArticle.innerHTML.length);
        }
        // Walk up and log each ancestor
        let el = link;
        for (let i = 0; i < 8; i++) {
          el = el.parentElement;
          if (!el || el === document.body) break;
          console.log("[FB Ad Blocker] Ancestor", i, ":", el.tagName, el.getAttribute("role"), el.className?.substring?.(0, 60));
        }
      }
    }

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

    // Method 2: Find by heading text "Stories" or "Reels" (only actual headings, not all spans)
    const headings = document.querySelectorAll("h2, h3, h4");
    for (const heading of headings) {
      const text = heading.textContent.trim();
      if (STORIES_REELS_LABELS.includes(text)) {
        // Walk up a few levels to find the section container, but not too far
        let container = heading;
        for (let i = 0; i < 5; i++) {
          if (!container.parentElement || container.parentElement === document.body) break;
          const parent = container.parentElement;
          const parentRole = parent.getAttribute("role");
          if (parentRole === "main" || parentRole === "feed") break;
          container = parent;
          // A stories/reels tray is typically wide — stop when we find a large enough container
          if (container.offsetWidth > 500 && container.offsetHeight > 150) break;
        }
        hideElement(container);
      }
    }

    // Method 3: Target horizontal carousel containers with story/reel links
    const storyLinks = document.querySelectorAll(
      'a[href*="/stories/"], a[href*="/reel/"]'
    );
    for (const link of storyLinks) {
      // Only target links that are inside a horizontal scrollable tray (carousel)
      let container = link;
      let foundCarousel = false;
      for (let i = 0; i < 6; i++) {
        if (!container.parentElement || container.parentElement === document.body) break;
        container = container.parentElement;
        const parentRole = container.getAttribute("role");
        if (parentRole === "main" || parentRole === "feed") break;
        const style = window.getComputedStyle(container);
        if (
          (style.overflowX === "auto" || style.overflowX === "scroll") &&
          container.offsetWidth > 400
        ) {
          // Go one more level up to get the section with the header
          if (
            container.parentElement &&
            container.parentElement !== document.body &&
            container.parentElement.getAttribute("role") !== "main" &&
            container.parentElement.getAttribute("role") !== "feed"
          ) {
            container = container.parentElement;
          }
          foundCarousel = true;
          break;
        }
      }
      // Only hide if we actually found a carousel — don't hide random story links
      if (foundCarousel) {
        hideElement(container);
      }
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
