import { SignInPage } from '@backstage/core-components';
import {
  configApiRef,
  githubAuthApiRef,
  useApi,
} from '@backstage/core-plugin-api';
import { createFrontendModule } from '@backstage/frontend-plugin-api';
import { SignInPageBlueprint } from '@backstage/plugin-app-react';
import type { SignInPageProps } from '@backstage/core-plugin-api';

const github = {
  id: 'github-auth-provider',
  title: 'GitHub',
  message: 'Sign in with your GitHub account',
  apiRef: githubAuthApiRef,
};

/**
 * Whether to offer guest sign-in. app-config.yaml declares the guest provider for local
 * development, and that config is merged into production too, so the key alone is not
 * enough: the backend refuses guest outside development (auth.environment, default
 * "development"). Mirror that rule so the cluster does not show a button that fails.
 */
export const guestSignInAllowed = (config: {
  has(key: string): boolean;
  getOptionalString(key: string): string | undefined;
}) =>
  config.has('auth.providers.guest') &&
  (config.getOptionalString('auth.environment') ?? 'development') ===
    'development';

// GitHub everywhere; guest only in local development (see guestSignInAllowed).
const KruzerSignInPage = (props: SignInPageProps) => {
  const config = useApi(configApiRef);
  const guestEnabled = guestSignInAllowed(config);
  return (
    <SignInPage
      {...props}
      title="Kruzer"
      align="center"
      providers={guestEnabled ? ['guest', github] : [github]}
    />
  );
};

const signInPage = SignInPageBlueprint.make({
  params: {
    loader: async () => KruzerSignInPage,
  },
});

export const signInModule = createFrontendModule({
  pluginId: 'app',
  extensions: [signInPage],
});
