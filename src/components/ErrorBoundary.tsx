import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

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
        <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex flex-col items-center justify-center p-6 text-center select-none font-sans">
          <div className="w-full max-w-md bg-[#161A1E] border border-[#2B3139] rounded-xl p-8 space-y-5 shadow-2xl">
            <div className="w-12 h-12 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-xl flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6 text-[#F6465D]" />
            </div>
            <div className="space-y-2">
              <h2 className="text-base font-bold text-[#EAECEF] uppercase tracking-wider">
                PANDA PANEL RECOVERY
              </h2>
              <p className="text-xs text-[#848E9C] leading-relaxed">
                A display exception occurred while rendering this view. Your session and ledger records remain intact.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="flex-1 px-4 py-2.5 bg-[#0B0E11] hover:bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] text-xs font-semibold rounded-lg transition"
              >
                Restore View
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="flex-1 px-4 py-2.5 bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] text-xs font-bold uppercase tracking-wider rounded-lg transition flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Terminal</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
