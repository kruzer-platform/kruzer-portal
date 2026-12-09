/*
 * crypto.randomUUID only exists in secure contexts (HTTPS or localhost). Locally the
 * portal is plain HTTP on portal.<VM-IP>.nip.io (no TLS until EKS), so browsers hide it,
 * and the signals plugin (SignalClient) calls it on every subscription: the page then
 * stays loading. crypto.getRandomValues is available in every context, so build the
 * same RFC 4122 version 4 UUID with it. Where the browser has randomUUID, this does
 * nothing. Imported first, before any plugin runs.
 */
if (
  typeof globalThis.crypto !== 'undefined' &&
  typeof globalThis.crypto.randomUUID !== 'function'
) {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    configurable: true,
    value: (): `${string}-${string}-${string}-${string}-${string}` => {
      const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40; // version 4
      b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
      const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(
        16,
        20,
      )}-${h.slice(20)}`;
    },
  });
}

export {};
