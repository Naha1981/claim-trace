// UX design switch: RETIRED. One design everywhere (Phase-4 four-fault fix).
// This used to read a browser-stored ?ui=v2/?ui=v1 key (and the server-side design switch
// endpoint) and switch the whole app between two designs mid-session — the same
// person could get a different product on a different browser or day. There is now exactly one
// design: the v2 screens (Daily Triage board, 16-section case workspace, TR4716 checklist) with
// every other route rendered inside the same shell. The old preview keys are never read or
// written; who may see or do what is still decided by the server on every request.
import React from 'react';

export type UiVersion = 'v2';

/** The one design. Kept as a function so call sites read the same as before. */
export function resolveUi(_preview?: unknown, _server?: unknown): UiVersion {
  return 'v2';
}

/** Same subscription shape as before, so App.tsx is unchanged: the value never changes. */
export function useUiVersion(): UiVersion {
  const [v] = React.useState<UiVersion>('v2');
  return v;
}
