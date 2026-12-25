import { friendlyMessage, safeErrorText } from '../friendlyError';

export const VERIFICATION_MESSAGE = "That verification code didn't match — please try again";
export const EXPIRED_SETTINGS_MESSAGE = 'Your sign-in has expired. Sign in again to manage your organisation.';
export function diagnosticCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as { code?: unknown; error?: { code?: unknown } | string };
  const value = (typeof b.error === 'object' && b.error !== null ? b.error.code : undefined) ?? b.code ?? (typeof b.error === 'string' ? b.error : undefined);
  return typeof value === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(value) ? value : undefined;
}
export function connectorMessage(code: string | null | undefined): string {
  if (/TIMEOUT|TIMED_OUT/.test(code ?? '')) return 'The connection took too long to answer. Try again. If it continues, ask your administrator to check the service.';
  if (/ROLE|FORBIDDEN|PERMISSION|DENIED/.test(code ?? '')) return 'Only an organisation administrator can test or manage this connection. Ask your administrator for help.';
  if (/CONFIG|NOT_CONNECTED/.test(code ?? '')) return 'Not connected yet. Ask your organisation administrator to set up the connection.';
  if (/AUTH|KEY/.test(code ?? '')) return 'The service did not accept the connection settings. Ask your administrator to check them.';
  if (/HTTP|RESPONSE|UPSTREAM/.test(code ?? '')) return 'The connected service could not complete the request. Try again. If it continues, ask your administrator to check the provider.';
  return 'The service could not be reached. Try again. If it continues, ask your administrator to check the connection.';
}
export class SettingsRequestError extends Error {
  readonly code?: string;
  constructor(readonly status: number, body: unknown) {
    const code = diagnosticCode(body);
    const text = code === 'MFA_CODE_INVALID' ? VERIFICATION_MESSAGE
      : code === 'MFA_SETUP_REQUIRED' ? 'Set up your authenticator before entering a verification code.'
      : code && /^(CLOUD_|BRIDGE_|PROVIDER_)/.test(code) ? connectorMessage(code)
      : code === 'INVALID_CREDENTIALS' ? 'The email address or password did not match. Check them and try again.'
      : status === 401 ? EXPIRED_SETTINGS_MESSAGE
      : status === 403 && /ROLE|FORBIDDEN|ADMIN_REQUIRED|PERMISSION/.test(code ?? '') ? 'Only an organisation administrator can perform this action. Ask your administrator for help.'
      : friendlyMessage(status, body);
    super(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/.test(text) ? 'That action could not be completed. Check the details and try again.' : safeErrorText(text)); this.code = code;
  }
}
export function settingsErrorMessage(error: unknown): string {
  if (error instanceof SettingsRequestError) return error.message;
  return safeErrorText(error, 'The service could not be reached. Check your connection and try again.');
}
export function safeConnectorText(message: string): string {
  // Never reflect a provider's raw code/stack into a user-facing sentence.
  if (/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\bHTTP\b|\b\d{3}\b/.test(message)) return connectorMessage(undefined);
  return safeErrorText(message, connectorMessage(undefined));
}
