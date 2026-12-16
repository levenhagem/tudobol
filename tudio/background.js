chrome.action.onClicked.addListener(async (tab) => {
  let post = {};
  if (/^https?:/.test(tab.url || "")) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const items = [...document.querySelectorAll("video,img")].filter(
            (e) => {
              const r = e.getBoundingClientRect();
              return (
                r.width > 100 &&
                r.height > 80 &&
                r.top < innerHeight &&
                r.bottom > 0
              );
            },
          );
          return {
            source: location.href,
            caption:
              String(getSelection()) ||
              document.querySelector('meta[property="og:description"]')
                ?.content ||
              "",
            media: [
              ...new Set(
                items
                  .map((e) => e.currentSrc || e.src)
                  .filter((u) => u?.startsWith("https://")),
              ),
            ].slice(0, 20),
          };
        },
      });
      post = result;
    } catch {}
  }
  const key = crypto.randomUUID();
  await chrome.storage.session.set({ [key]: post });
  await chrome.tabs.create({ url: chrome.runtime.getURL("send.html#" + key) });
});
