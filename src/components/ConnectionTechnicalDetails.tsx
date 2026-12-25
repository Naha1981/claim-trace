import React from 'react';
import { diagnosticCode } from '../lib/auth/settingsMessages';

/** Whitelisted diagnostics only: never dump a response, credentials, prompt or stack. */
export function ConnectionTechnicalDetails({ code, status }: { code?: string | null; status?: number | null }) {
  const safeCode = diagnosticCode({ code });
  const safeStatus = typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
  if (!safeCode && !safeStatus) return null;
  return <details className="text-xs" data-testid="connection-technical-details">
    <summary className="cursor-pointer">Technical details for IT</summary>
    <dl>{safeCode && <><dt>Diagnostic reference</dt><dd>{safeCode}</dd></>}{safeStatus && <><dt>Provider response status</dt><dd>{safeStatus}</dd></>}</dl>
  </details>;
}
