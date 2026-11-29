window.clicks = [];
for (const t of ["pointerdown", "click"]) document.addEventListener(t, (e) => window.clicks.push(t + ":" + e.target.tagName), true);
