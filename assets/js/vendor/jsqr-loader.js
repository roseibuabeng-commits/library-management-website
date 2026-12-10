/**
 * Lazily loads the vendored jsQR decoder (UMD build) the first time a camera
 * scan starts, so the 130 KB payload is not part of the initial page load.
 */
let loading = null;

export function loadJsQR() {
  if (globalThis.jsQR) return Promise.resolve(globalThis.jsQR);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../../vendor/jsqr.min.js', import.meta.url).href;
    script.async = true;
    script.onload = () => {
      if (globalThis.jsQR) resolve(globalThis.jsQR);
      else reject(new Error('QR decoder failed to initialise'));
    };
    script.onerror = () => reject(new Error('Could not load the QR decoder. Check your connection and try again.'));
    document.head.appendChild(script);
  });
  return loading;
}
