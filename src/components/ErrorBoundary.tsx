import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportCrash } from '../lib/monitoring';
import { hideShell } from '../lib/shell';
import { CrashScreen } from './CrashScreen';

/** Reports a render crash (when monitoring is on) and shows a way back instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    hideShell();
    reportCrash({ error, source: info });
  }

  render() {
    return this.state.crashed ? <CrashScreen /> : this.props.children;
  }
}
