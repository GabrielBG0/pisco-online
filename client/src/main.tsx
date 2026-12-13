import { createRoot } from 'react-dom/client';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-700.css';
import '@fontsource/figtree/latin-800.css';
import '@fontsource/figtree/latin-ext-500.css';
import '@fontsource/figtree/latin-ext-700.css';
import '@fontsource/figtree/latin-ext-800.css';
import '@fontsource/fraunces/latin-900.css';
import '@fontsource/fraunces/latin-ext-900.css';
import '@fontsource/source-serif-4/latin-900.css';
import { App } from './App';
import './styles/base.css';
import './styles/table.css';
import './styles/screens.css';

const start = () => createRoot(document.getElementById('root')!).render(<App />);
const params = new URLSearchParams(location.search);
// Screenshot fixtures exist only in development; this branch is removed from production builds.
if (import.meta.env.DEV && params.has('fixture')) {
  void import('./dev/fixtures').then((m) => {
    m.loadFixture(params);
    start();
  });
} else start();
