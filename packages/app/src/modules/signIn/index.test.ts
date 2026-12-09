import { guestSignInAllowed } from './index';

// The two lookups the function makes, over a plain object shaped like the frontend config.
const config = (auth: Record<string, any>) => ({
  has: (key: string) =>
    key === 'auth.providers.guest' ? Boolean(auth.providers?.guest) : false,
  getOptionalString: (key: string) =>
    key === 'auth.environment' ? auth.environment : undefined,
});

describe('guestSignInAllowed', () => {
  it('offers guest in local development (no environment set)', () => {
    expect(guestSignInAllowed(config({ providers: { guest: {} } }))).toBe(true);
  });

  it('hides guest in the cluster, where the backend refuses it', () => {
    // What the cluster's frontend receives: app-config.yaml merged with production.
    expect(
      guestSignInAllowed(
        config({
          environment: 'production',
          providers: { github: {}, guest: {} },
        }),
      ),
    ).toBe(false);
  });

  it('hides guest when the provider is not configured', () => {
    expect(guestSignInAllowed(config({ providers: { github: {} } }))).toBe(
      false,
    );
  });
});
