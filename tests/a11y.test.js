/**
 * Accessibility guardrails: static checks on the markup and styles so
 * regressions (missing landmarks, focus styles, reduced motion) fail CI.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const css = read('assets/styles.css');
const js = read('assets/app.js');

test('document declares language, title and viewport', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.match(html, /name="viewport"/);
});

test('page has landmarks and a skip link', () => {
  assert.match(html, /<header class="topbar">/);
  assert.match(html, /<nav[^>]*aria-label="Main navigation"/);
  assert.match(html, /<main id="view"[^>]*tabindex="-1"/);
  assert.match(html, /<footer/);
  assert.match(html, /class="skip-link"/);
});

test('interactive controls have accessible names', () => {
  assert.match(html, /id="bell-btn"[^>]*aria-label="Notifications"/);
  assert.match(html, /aria-controls="notif-panel"/);
  assert.match(html, /aria-expanded="false"/);
});

test('live regions announce toasts', () => {
  assert.match(html, /id="toast-root"[^>]*aria-live="polite"/);
  assert.match(html, /id="toast-root"[^>]*role="status"/);
});

test('stylesheet provides visible focus styles', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /outline:\s*2px solid var\(--accent\)/);
});

test('stylesheet respects reduced motion preferences', () => {
  assert.match(css, /prefers-reduced-motion/);
});

test('stylesheet has a visually-hidden utility for the file input', () => {
  assert.match(css, /\.sr-only\s*\{/);
  assert.match(js, /class="sr-only"/);
});

test('app keeps ARIA state in sync (expanded, pressed, current)', () => {
  assert.match(js, /aria-expanded/);
  assert.match(js, /aria-pressed/);
  assert.match(js, /aria-current/);
});

test('verification modal is keyboard operable and labelled', () => {
  assert.match(js, /aria-labelledby="verify-title"/);
  assert.match(js, /id="verify-title"/);
  assert.match(js, /Escape/);
  assert.match(js, /\.focus\(\)/);
});

test('score rings expose their value to assistive tech', () => {
  assert.match(js, /role="img" aria-label="\$\{pct\(score\)\} confidence"/);
});

test('forms use native validation and autocomplete hints', () => {
  assert.equal(js.includes('novalidate'), false, 'the report form should not disable native validation');
  assert.match(js, /autocomplete="name"/);
  assert.match(js, /autocomplete="email"/);
});
