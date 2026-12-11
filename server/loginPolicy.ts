/** Sign-in must be on for anything but synthetic sample data. Refuse to start otherwise. */
export function assertLoginForRealData(env: NodeJS.ProcessEnv = process.env): void {
  const mode = env.CLAIMTRACE_DATA_MODE || 'synthetic';
  if (mode !== 'synthetic' && env.NAHASHIELD_LOGIN !== 'on') {
    throw Error('LOGIN_REQUIRED_FOR_REAL_DATA: set NAHASHIELD_LOGIN=on before using any data mode other than synthetic.');
  }
}
