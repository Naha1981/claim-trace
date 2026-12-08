// New task → Pick a task: "What should we check?", one input, suggestions
// and the task cards. The full agent roster lives under My agents.
import React from 'react';

const WorkforceTabs = React.lazy(() => import('../WorkforceTabs').then((m) => ({ default: m.WorkforceTabs })));
const Loading = <div className="p-6 text-sm" role="status">Loading...</div>;

export function WorkforcePanel({ activeRole, onRecorded }: { activeRole: string; onRecorded: () => void }) {
  return <React.Suspense fallback={Loading}><WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} /></React.Suspense>;
}
