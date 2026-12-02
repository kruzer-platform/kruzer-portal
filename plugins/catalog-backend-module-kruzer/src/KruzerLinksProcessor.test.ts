import { Entity } from '@backstage/catalog-model';
import {
  GRAFANA_NAMESPACE_DASHBOARD_UID,
  KruzerLinksProcessor,
} from './KruzerLinksProcessor';

const entity = (
  annotations: Record<string, string>,
  links?: any[],
): Entity => ({
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: { name: 'payments-api', annotations, ...(links ? { links } : {}) },
  spec: { type: 'service', owner: 'group:platform', lifecycle: 'experimental' },
});

const urls = {
  argocd: 'http://argocd.example/',
  grafana: 'http://grafana.example',
};

describe('KruzerLinksProcessor', () => {
  it('adds an Argo CD link from argocd/app-name', async () => {
    const out = await new KruzerLinksProcessor(urls).preProcessEntity(
      entity({ 'argocd/app-name': 'payments-api' }),
    );
    expect(out.metadata.links).toEqual([
      expect.objectContaining({
        title: 'Argo CD',
        url: 'http://argocd.example/applications/argocd/payments-api',
      }),
    ]);
  });

  it('adds a Grafana link from backstage.io/kubernetes-namespace', async () => {
    const out = await new KruzerLinksProcessor(urls).preProcessEntity(
      entity({ 'backstage.io/kubernetes-namespace': 'payments-api' }),
    );
    expect(out.metadata.links?.[0]).toEqual(
      expect.objectContaining({
        title: 'Grafana',
        url: `http://grafana.example/d/${GRAFANA_NAMESPACE_DASHBOARD_UID}?var-namespace=payments-api`,
      }),
    );
  });

  it('keeps existing links and never duplicates', async () => {
    const own = { url: 'https://example.com/runbook', title: 'Runbook' };
    const argocd = {
      url: 'http://argocd.example/applications/argocd/payments-api',
      title: 'Argo CD',
    };
    const out = await new KruzerLinksProcessor(urls).preProcessEntity(
      entity({ 'argocd/app-name': 'payments-api' }, [own, argocd]),
    );
    expect(out.metadata.links).toEqual([own, argocd]);
  });

  it('adds nothing without annotations or without configured URLs', async () => {
    const plain = entity({});
    expect(await new KruzerLinksProcessor(urls).preProcessEntity(plain)).toBe(
      plain,
    );
    const annotated = entity({
      'argocd/app-name': 'x',
      'backstage.io/kubernetes-namespace': 'x',
    });
    expect(await new KruzerLinksProcessor({}).preProcessEntity(annotated)).toBe(
      annotated,
    );
  });
});
