import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/dict';

export interface WebGLErrorBoundaryProps {
  children: ReactNode;
  onRetry?: () => void;
}

interface InnerBoundaryProps {
  children: ReactNode;
  fallback: (retry: () => void) => ReactNode;
  onRetry?: () => void;
  resetSignal: number;
}

interface InnerBoundaryState {
  hasError: boolean;
}

class WebGLReactErrorBoundary extends Component<InnerBoundaryProps, InnerBoundaryState> {
  state: InnerBoundaryState = { hasError: false };

  static getDerivedStateFromError(): InnerBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by rendering the bilingual fallback panel
  }

  componentDidUpdate(prevProps: InnerBoundaryProps) {
    if (prevProps.resetSignal !== this.props.resetSignal && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      return this.props.fallback(this.handleRetry);
    }
    return this.props.children;
  }
}

export function WebGLErrorBoundary({ children, onRetry }: WebGLErrorBoundaryProps) {
  const { t } = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleLost = (event: Event) => {
      event.preventDefault();
      setContextLost(true);
    };

    const handleRestored = () => {
      setContextLost(false);
    };

    el.addEventListener('webglcontextlost', handleLost, true);
    el.addEventListener('webglcontextrestored', handleRestored, true);
    return () => {
      el.removeEventListener('webglcontextlost', handleLost, true);
      el.removeEventListener('webglcontextrestored', handleRestored, true);
    };
  }, []);

  const handleRetry = useCallback(() => {
    setContextLost(false);
    setAttempt((n) => n + 1);
    onRetry?.();
  }, [onRetry]);

  const renderFallback = useCallback(
    (kind: 'context' | 'render', retryFn: () => void) => (
      <div
        data-testid="webgl-fallback"
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center bg-[var(--bg)] px-6 text-center"
      >
        <div className="max-w-md border border-[var(--border-strong)] bg-[var(--surface)] p-6">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] uppercase text-[var(--alert)]">
            {t('webglEyebrow')}
          </div>
          <h3 className="mt-2 font-display text-[18px] text-[var(--text)]">
            {t('webglTitle')}
          </h3>
          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            {kind === 'context' ? t('webglContextLost') : t('webglRenderError')}
          </p>
          <button
            type="button"
            onClick={retryFn}
            className="mt-5 font-mono-tech text-[11px] text-[var(--text)] pb-0.5 border-b border-[var(--text)] hover:opacity-70 transition-opacity cursor-pointer"
          >
            {t('webglRetry')}
          </button>
        </div>
      </div>
    ),
    [t]
  );

  return (
    <div ref={containerRef} className="relative h-full w-full">
      <WebGLReactErrorBoundary
        resetSignal={attempt}
        onRetry={handleRetry}
        fallback={(retryFn) => renderFallback('render', retryFn)}
      >
        <div key={attempt} className="h-full w-full">
          {children}
        </div>
      </WebGLReactErrorBoundary>

      {contextLost && (
        <div className="absolute inset-0 z-30">
          {renderFallback('context', handleRetry)}
        </div>
      )}
    </div>
  );
}
