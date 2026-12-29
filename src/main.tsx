import {WorkspaceNotice} from './components/WorkspaceNotice';
import React from 'react';
const PublicReview = React.lazy(() => import('./components/PublicReview').then(m => ({ default: m.PublicReview })));
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {authHeader, storedAuth} from './lib/auth/clientAuth.ts';
import {lookingAround} from './lib/sampleAccess.ts';
import {resumeSession, startSessionKeeper} from './lib/auth/sessionKeeper.ts';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import { parseRouteFromLocation } from './routes.ts';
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
import './components/ClaimEvidenceVaultDashboard.css';
import './design.css';
import './glance.css';
import {installChunkReload} from './lib/chunkReload.ts';
installChunkReload();

try { const theme=localStorage.getItem('nahashield-theme')==='dark'?'dark':'light';document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark'); } catch {document.documentElement.dataset.theme='light';}
async function mount(){
// Renew an expired organisation sign-in before the first load, then keep it alive (no hourly sign-out).
await resumeSession();
// Keep the public landing, account screen, worked example, and public reviews reachable while
// requiring sign-in or an explicit sample choice for the rest of the workspace.
const route = parseRouteFromLocation();
const publicRoute = route === '/' || route === '/login' || route === '/see-worked-case-example' ||
  route.startsWith('/see-worked-case-example/') || location.pathname.startsWith('/review');
const signedIn = Boolean(storedAuth());
const sampleMode = lookingAround();
if (!signedIn && !sampleMode && !publicRoute) location.replace('/login');
startSessionKeeper();
const warmup = new AbortController();
const warmupTimer = window.setTimeout(() => warmup.abort(), 10_000);
const warmupRequest = fetch('/api/workspace', { headers: authHeader(), signal: warmup.signal })
  .catch(() => undefined)
  .finally(() => window.clearTimeout(warmupTimer));
// The boot splash (#124 behaviour, restored): hold the static splash while the host wakes,
// bounded by the 10-second abort above, so first paint is never a half-loaded screen.
await warmupRequest;
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {location.pathname.startsWith('/review')?<React.Suspense fallback={null}><WorkspaceNotice/><PublicReview module={location.pathname.split('/')[2]||'workforce'}/></React.Suspense>:<App/>}
  </ErrorBoundary>,
);

}
void mount();
