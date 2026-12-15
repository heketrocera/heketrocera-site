if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  for (const story of document.querySelectorAll("[data-story-reveal]")) {
    const paragraphs = [...story.querySelectorAll("p")];
    const wordCount = paragraphs.reduce(
      (total, paragraph) => total + (paragraph.textContent.match(/\S+/g)?.length ?? 0),
      0,
    );
    const step = Math.min(38, 2600 / Math.max(1, wordCount - 1));
    let wordIndex = 0;

    for (const paragraph of paragraphs) {
      const words = document.createDocumentFragment();

      // Keep the original spaces so line breaks and reading order stay natural.
      for (const token of paragraph.textContent.split(/(\s+)/)) {
        if (!token) continue;

        if (/^\s+$/.test(token)) {
          words.append(token);
        } else {
          const word = document.createElement("span");
          word.className = "story-word";
          word.textContent = token;
          word.style.setProperty("--word-delay", `${wordIndex * step}ms`);
          words.append(word);
          wordIndex += 1;
        }
      }

      paragraph.replaceChildren(words);
    }
  }
}
