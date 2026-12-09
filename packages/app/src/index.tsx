// First: crypto.randomUUID for insecure contexts (plain HTTP), before any plugin runs.
import './polyfills';
import '@backstage/cli/asset-types';
import ReactDOM from 'react-dom/client';
import App from './App';
import '@backstage/ui/css/styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(App.createRoot());
