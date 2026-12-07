import {WorkspaceNotice} from './components/WorkspaceNotice';
import React from 'react';
const PublicReview = React.lazy(() => import('./components/PublicReview').then(m => ({ default: m.PublicReview })));
const PublicMapPreview = React.lazy(() => import('./components/PublicMapPreview').then(m => ({ default: m.PublicMapPreview })));
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {authHeader} from './lib/auth/clientAuth.ts';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './index.css';
import './enterprise.css';
import './redesign.css';
import './polish.css';
import {installChunkReload} from './lib/chunkReload.ts';
installChunkReload();

try { const theme=localStorage.getItem('nahashield-theme')==='dark'?'dark':'light';document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark'); } catch {document.documentElement.dataset.theme='light';}
async function mount(){
try { await fetch('/api/workspace',{headers:authHeader()}); } catch { /* Prepared field shell must still mount offline; API data is never cached. */ }
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {location.pathname.startsWith('/review')?<React.Suspense fallback={null}><WorkspaceNotice/><PublicReview module={location.pathname.split('/')[2]||'workforce'}/></React.Suspense>:location.pathname==='/map-preview'?<React.Suspense fallback={null}><WorkspaceNotice/><PublicMapPreview/></React.Suspense>:<App/>}
  </ErrorBoundary>,
);

}
void mount();
