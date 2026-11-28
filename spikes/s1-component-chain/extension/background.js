// Keeps results so the test runner can read them from the service worker.
self.__pekS1Results = [];
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "s1-chain") {
    self.__pekS1Results.push(msg.record);
    console.log("[pek-s1 bg]", JSON.stringify(msg.record));
  }
});
