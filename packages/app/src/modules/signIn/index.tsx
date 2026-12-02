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

// GitHub everywhere; "guest" only where the backend has that provider configured
// (local development: app-config.yaml). In the cluster only GitHub exists.
const KruzerSignInPage = (props: SignInPageProps) => {
  const config = useApi(configApiRef);
  const guestEnabled = config.has('auth.providers.guest');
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
