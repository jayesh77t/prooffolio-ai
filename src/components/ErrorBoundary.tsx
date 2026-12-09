import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  resetKey?: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected rendering error occurred.',
    };
  }

  /** Clears a previous error whenever the parent changes esetKey (for example on tab switch). */
  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { hasError: false, errorMessage: '', resetKey: props.resetKey };
    }
    return null;
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="p-6 rounded-xl bg-[#10231D] border border-[#F87171]/40 space-y-4 max-w-xl mx-auto my-8"
        >
          <div className="flex items-center gap-2.5 text-[#F87171]">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#ECFDF5]">Workspace Panel Recovery</h2>
          </div>
          <p className="text-sm text-[#99B8AE]">
            This view encountered a display error: <span className="text-[#ECFDF5]">{this.state.errorMessage}</span>
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-sm font-medium text-[#ECFDF5] cursor-pointer"
          >
            <RotateCw className="w-4 h-4" aria-hidden="true" />
            Retry Panel
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
