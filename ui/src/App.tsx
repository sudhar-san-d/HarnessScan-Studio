import React, { useEffect, useState } from 'react';
import { AppShell } from './shell/AppShell';
import { SplashScreen } from './shell/SplashScreen';
import { useAppStore } from './store/useAppStore';
import { BenchmarkWorkspace } from './workspaces/BenchmarkWorkspace';
import { BenchWorkspace } from './workspaces/BenchWorkspace';
import { CompareWorkspace } from './workspaces/CompareWorkspace';
import { DecideWorkspace } from './workspaces/DecideWorkspace';
import { NetlistGraphWorkspace } from './workspaces/NetlistGraphWorkspace';
import { ReportWorkspace } from './workspaces/ReportWorkspace';

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState(true);
  const workspace = useAppStore((s) => s.workspace);
  const initApp = useAppStore((s) => s.initApp);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  return (
    <>
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
      <AppShell>
        {workspace === 'bench' && <BenchWorkspace />}
        {workspace === 'graph' && <NetlistGraphWorkspace />}
        {workspace === 'compare' && <CompareWorkspace />}
        {workspace === 'benchmark' && <BenchmarkWorkspace />}
        {workspace === 'report' && <ReportWorkspace />}
        {workspace === 'decide' && <DecideWorkspace />}
      </AppShell>
    </>
  );
};

export default App;
