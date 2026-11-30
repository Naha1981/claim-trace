// Ledger alerts raised by the savings ledger (freeze, reverse). Held in this browser.
const KEY = 'ct-ledger-alerts';
export function getLedgerAlerts(): string[] { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } }
export function pushLedgerAlert(text: string) { try { localStorage.setItem(KEY, JSON.stringify([...getLedgerAlerts(), `${new Date().toISOString().slice(11, 19)} ${text}`])); window.dispatchEvent(new Event('ct-ledger-alerts')); } catch { /* storage unavailable */ } }
export function clearLedgerAlerts() { try { localStorage.removeItem(KEY); window.dispatchEvent(new Event('ct-ledger-alerts')); } catch { /* storage unavailable */ } }
