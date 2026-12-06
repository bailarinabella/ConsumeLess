import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
  resetLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'Ocurrió un error inesperado en esta vista.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ConsumeLess ErrorBoundary]', error, info.componentStack);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="cl-card mx-auto my-6 max-w-md space-y-3 border-[var(--cl-bad)]/40 p-5 text-center"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--cl-bad)]/10 text-[var(--cl-bad)]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h2 className="text-[16px] font-bold text-[var(--cl-ink)]">
            {this.props.fallbackTitle || 'Algo salió mal en esta pantalla'}
          </h2>
          <p className="text-[12.5px] text-[var(--cl-mute)]">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleRecover}
            className="cl-grad mx-auto flex min-h-[42px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-[13px] font-bold text-white"
          >
            <RotateCcw className="h-4 w-4" />
            <span>{this.props.resetLabel || 'Restablecer y continuar'}</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
