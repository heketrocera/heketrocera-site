const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8');

test('cookie floater mirrors moth four throughout its animation', () => {
  assert.match(read('assets/cookie-consent.js'), /assetURL\("images\/PhospherMothBat4\.svg"\)/);
  const css = read('assets/cookie-consent.css');
  assert.match(css, /\.cookie-moth-art\{[^}]*transform:scaleX\(-1\)/);
  assert.match(css, /translateY\(0\) scaleX\(-1\)/);
  assert.match(css, /translateY\(-3px\) scaleX\(-1\)/);
});

test('About moth fills its own text-height column without cropping', () => {
  assert.match(read('index.html'), /class="home-about-art">\s*<img class="home-about-moth" src="assets\/images\/PhospherMothBat2\.svg"/);
  const css = read('assets/home.css');
  assert.match(css, /\.home-about-art\s*\{[^}]*align-self: stretch/);
  assert.match(css, /\.home-about-moth\s*\{[^}]*height: 100%;[^}]*object-fit: contain/);
});

test('navigation spans the masthead and wraps without shrinking links', () => {
  const css = read('assets/site.css');
  assert.match(css, /\.site-nav\s*\{[^}]*width: 100%/);
  assert.match(css, /\.site-nav ul\s*\{[^}]*justify-content: space-between/);
  assert.match(css, /\.site-nav li\s*\{[^}]*flex: 1 0 auto/);
  assert.match(css, /\.site-nav ul,\s*\.social-links\s*\{[^}]*flex-wrap: wrap/);
});
