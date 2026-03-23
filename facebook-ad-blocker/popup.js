const toggle = document.getElementById("toggle");
const countEl = document.getElementById("count");
const statusEl = document.getElementById("status");

// Load saved state
chrome.storage.local.get(["enabled", "blockedCount"], (result) => {
  const isEnabled = result.enabled !== undefined ? result.enabled : true;
  toggle.checked = isEnabled;
  updateStatusText(isEnabled);
  countEl.textContent = result.blockedCount || 0;
});

// Get live count from content script
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0];
  if (tab && tab.url && tab.url.includes("facebook.com")) {
    chrome.tabs.sendMessage(tab.id, { type: "getCount" }, (response) => {
      if (response && response.count !== undefined) {
        countEl.textContent = response.count;
      }
    });
  }
});

toggle.addEventListener("change", () => {
  const isEnabled = toggle.checked;
  chrome.storage.local.set({ enabled: isEnabled });
  updateStatusText(isEnabled);

  // Notify content script
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (tab && tab.url && tab.url.includes("facebook.com")) {
      chrome.tabs.sendMessage(tab.id, { type: "toggle", enabled: isEnabled });
    }
  });
});

function updateStatusText(isEnabled) {
  if (isEnabled) {
    statusEl.textContent = "Protection active";
    statusEl.className = "status active";
  } else {
    statusEl.textContent = "Protection paused";
    statusEl.className = "status";
  }
}
