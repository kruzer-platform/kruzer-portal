export interface Config {
  /** Kruzer-specific settings, set per environment by kruzer-platform. */
  kruzer?: {
    /** Links to the platform tools, shown on the home page. */
    links?: {
      /** @visibility frontend */
      argocd?: string;
      /** @visibility frontend */
      grafana?: string;
      /** @visibility frontend */
      openbao?: string;
    };
  };
}
