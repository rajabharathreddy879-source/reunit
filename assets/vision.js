/**
 * Reunit client vision: turns an uploaded image into a perceptual
 * fingerprint + a small thumbnail, entirely in the browser.
 */
window.LFVision = (function () {
  'use strict';

  const HASH_SIZE = 256;   // canvas size used for fingerprinting
  const THUMB_MAX = 360;   // longest edge of the stored thumbnail

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
      img.src = url;
    });
  }

  function drawToCanvas(img, max) {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  }

  async function analyzeFile(file) {
    if (!file || !file.type.startsWith('image/')) throw new Error('Please choose an image file');
    if (file.size > 8 * 1024 * 1024) throw new Error('Image is too large (max 8 MB)');
    const img = await loadImage(file);

    const hashCanvas = drawToCanvas(img, HASH_SIZE);
    const ctx = hashCanvas.getContext('2d');
    const data = ctx.getImageData(0, 0, hashCanvas.width, hashCanvas.height);
    const fingerprint = window.LFFingerprint.fingerprint(data.data, hashCanvas.width, hashCanvas.height);

    const thumbCanvas = drawToCanvas(img, THUMB_MAX);
    const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

    return { fingerprint, dataUrl, width: img.width, height: img.height };
  }

  return { analyzeFile };
})();
