import {WorkspaceNotice} from './components/WorkspaceNotice';
import React from 'react';
const PublicReview = React.lazy(() => import('./components/PublicReview').then(m => ({ default: m.PublicReview })));
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {authHeader, storedAuth} from './lib/auth/clientAuth.ts';
import {lookingAround} from './lib/sampleAccess.ts';
import {resumeSession, startSessionKeeper} from './lib/auth/sessionKeeper.ts';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import '@fontsource-variable/noto-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './index.css';
import './enterprise.css';
import './tokens.css';
import './redesign.css';
import './polish.css';
import './unify.css';
import './shell.css';
import './design.css';
import './glance.css';
import {installChunkReload} from './lib/chunkReload.ts';
installChunkReload();

try { const theme=localStorage.getItem('nahashield-theme')==='dark'?'dark':'light';document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark'); } catch {document.documentElement.dataset.theme='light';}
async function mount(){
// Renew an expired organisation sign-in before the first load, then keep it alive (no hourly sign-out).
await resumeSession();
// Every visitor lands on the sign-in screen first. The sample workspace opens only through the
// "Look around the sample workspace without signing in" link (src/lib/sampleAccess.ts).
if (!storedAuth() && !lookingAround() && location.pathname !== '/login' && !location.pathname.startsWith('/review')) location.replace('/login');
startSessionKeeper();
const warmup = new AbortController();
const warmupTimer = window.setTimeout(() => warmup.abort(), 10_000);
try {
  await fetch('/api/workspace', { headers: authHeader(), signal: warmup.signal });
} catch {
  /* This request only wakes the host. App's /api/state retry ladder loads real workspace data. */
} finally {
  window.clearTimeout(warmupTimer);
}
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {location.pathname.startsWith('/review')?<React.Suspense fallback={null}><WorkspaceNotice/><PublicReview module={location.pathname.split('/')[2]||'workforce'}/></React.Suspense>:<App/>}
  </ErrorBoundary>,
);

}
void mount();
