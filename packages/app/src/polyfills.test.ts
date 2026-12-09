describe('crypto.randomUUID polyfill', () => {
  const original = globalThis.crypto.randomUUID;
  afterEach(() => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: original,
    });
    jest.resetModules();
  });

  it('provides RFC 4122 v4 UUIDs when the browser hides randomUUID (insecure context)', () => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: undefined,
    });
    jest.isolateModules(() => require('./polyfills'));
    const ids = Array.from({ length: 50 }, () =>
      globalThis.crypto.randomUUID(),
    );
    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("leaves the browser's own randomUUID alone", () => {
    const native = jest.fn(
      () => '00000000-0000-4000-8000-000000000000' as const,
    );
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: native,
    });
    jest.isolateModules(() => require('./polyfills'));
    expect(globalThis.crypto.randomUUID).toBe(native);
  });
});
