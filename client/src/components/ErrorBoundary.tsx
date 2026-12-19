import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unknown rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-[#050811] text-slate-200 p-6">
          <div className="max-w-md rounded-2xl bg-slate-900/90 border border-rose-500/40 p-6 text-center shadow-2xl">
            <AlertTriangle className="w-9 h-9 text-rose-400 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-white">3D Viewport Unavailable</h2>
            <p className="text-xs text-slate-400 mt-2">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 rounded-lg bg-sky-500/20 border border-sky-400/50 text-sky-200 text-xs font-medium hover:bg-sky-500/30"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
