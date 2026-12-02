# @internal/plugin-catalog-backend-module-kruzer

Catalog module of the Kruzer portal. Adds links to every entity that declares where it runs:

| Annotation                                | Link added                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `argocd/app-name: <app>`                  | **Argo CD**: `<kruzer.links.argocd>/applications/argocd/<app>`                                    |
| `backstage.io/kubernetes-namespace: <ns>` | **Grafana**: the "Kubernetes / Compute Resources / Namespace (Pods)" dashboard filtered by `<ns>` |

The base URLs come from config (`kruzer.links.argocd`, `kruzer.links.grafana`), set per environment by `kruzer-platform`: a `catalog-info.yaml` never holds a domain, because the local one contains the VM IP. Links the entity already has are kept, and none is duplicated.
