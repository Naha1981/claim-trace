// Ledger alerts raised by the savings ledger (freeze, reverse). Held in this browser tab only.
const KEY = 'ct-ledger-alerts';
export function getLedgerAlerts(): string[] { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; } }
export function pushLedgerAlert(text: string) { try { sessionStorage.setItem(KEY, JSON.stringify([...getLedgerAlerts(), `${new Date().toISOString().slice(11, 19)} ${text}`])); window.dispatchEvent(new Event('ct-ledger-alerts')); } catch { /* storage unavailable */ } }
export function clearLedgerAlerts() { try { sessionStorage.removeItem(KEY); window.dispatchEvent(new Event('ct-ledger-alerts')); } catch { /* storage unavailable */ } }
