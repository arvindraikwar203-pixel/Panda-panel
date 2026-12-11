import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error caught by ErrorBoundary:", error, errorInfo);
  }

  public handleReload = () => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false, error: null });
    }
  };

  public handleReset = () => {
    try {
      window.dispatchEvent(new CustomEvent("panda-panel-recover"));
    } catch {
      // Ignore event dispatch errors
    }
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-black text-slate-200 flex flex-col items-center justify-center p-6 text-center select-none font-sans">
          <div className="w-16 h-16 bg-red-600/10 border border-red-500/30 rounded-2xl flex items-center justify-center shadow-lg mb-4">
            <AlertCircle className="w-8 h-8 text-red-500" />
          </div>
          <h2 className="text-xl font-black text-slate-100 uppercase tracking-widest">
            PANDA PANEL RECOVERY
          </h2>
          <p className="text-xs text-slate-400 max-w-sm mt-2 leading-relaxed">
            The interface encountered a temporary visual hiccup. Your account and ledger data remain 100% safe and intact.
          </p>
          <div className="flex gap-3 mt-6">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold rounded-xl transition"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-5 py-2 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 text-white text-xs font-black uppercase tracking-wider rounded-xl shadow-lg transition flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
