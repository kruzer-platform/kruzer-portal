/*
 * Hi!
 *
 * Note that this is an EXAMPLE Backstage backend. Please check the README.
 *
 * Happy hacking!
 */

import { createBackend } from '@backstage/backend-defaults';

const backend = createBackend();

backend.add(import('@backstage/plugin-app-backend'));
backend.add(import('@backstage/plugin-proxy-backend'));

// scaffolder plugin
backend.add(import('@backstage/plugin-scaffolder-backend'));
backend.add(import('@backstage/plugin-scaffolder-backend-module-github'));

// techdocs plugin
backend.add(import('@backstage/plugin-techdocs-backend'));

// auth plugin
backend.add(import('@backstage/plugin-auth-backend'));
// See https://backstage.io/docs/backend-system/building-backends/migrating#the-auth-plugin
// Guest sign-in: only where app-config enables it (local development).
backend.add(import('@backstage/plugin-auth-backend-module-guest-provider'));
// GitHub sign-in (OAuth App), resolved against the User entities of catalog/org.yaml.
backend.add(import('@backstage/plugin-auth-backend-module-github-provider'));

// catalog plugin
backend.add(import('@backstage/plugin-catalog-backend'));
backend.add(
  import('@backstage/plugin-catalog-backend-module-scaffolder-entity-model'),
);
// Discovers catalog-info.yaml in every repo of the organization (GitHub App).
backend.add(import('@backstage/plugin-catalog-backend-module-github'));
// Kruzer: Argo CD and Grafana links on the entities that declare their app/namespace.
backend.add(import('@internal/plugin-catalog-backend-module-kruzer'));

// See https://backstage.io/docs/features/software-catalog/configuration#subscribing-to-catalog-errors
backend.add(import('@backstage/plugin-catalog-backend-module-logs'));

// permission plugin
backend.add(import('@backstage/plugin-permission-backend'));
// See https://backstage.io/docs/permissions/getting-started for how to create your own permission policy
backend.add(
  import('@backstage/plugin-permission-backend-module-allow-all-policy'),
);

// search plugin
backend.add(import('@backstage/plugin-search-backend'));

// search engine
// See https://backstage.io/docs/features/search/search-engines
backend.add(import('@backstage/plugin-search-backend-module-pg'));

// search collators
backend.add(import('@backstage/plugin-search-backend-module-catalog'));
backend.add(import('@backstage/plugin-search-backend-module-techdocs'));

// kubernetes plugin
backend.add(import('@backstage/plugin-kubernetes-backend'));

// Argo CD (Roadie): status of each entity's application, through our backend with the
// read-only token of the "backstage" account (kruzer-platform T10).
backend.add(import('@roadiehq/backstage-plugin-argo-cd-backend'));

// user settings plugin
backend.add(import('@backstage/plugin-user-settings-backend'));

// signals: live updates from backend to frontend. The user-settings storage of the
// frontend (core.storage) depends on it, so it is required, not optional.
backend.add(import('@backstage/plugin-signals-backend'));

// mcp actions plugin: exposes the actions of the plugins in backend.actions.pluginSources
// (only kruzer) as MCP tools at /api/mcp-actions/v1.
backend.add(import('@backstage/plugin-mcp-actions-backend'));
// Kruzer: the platform MCP's tools (find_service, ..., create_service).
backend.add(import('@internal/plugin-kruzer-backend'));
// kruzer:protect-repo: the services ruleset on a new repo (kruzer-platform ADR 0018).
backend.add(import('@internal/plugin-scaffolder-backend-module-kruzer'));

backend.start();
