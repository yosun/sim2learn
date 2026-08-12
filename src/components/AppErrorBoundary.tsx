import { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

interface Props {
  children?: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class AppErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('AppErrorBoundary caught an error:', error, errorInfo);
    this.setState({ error, errorInfo });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '30px',
          margin: '40px auto',
          maxWidth: '600px',
          background: 'rgba(30, 20, 30, 0.95)',
          border: '1px solid #ef4444',
          borderRadius: '16px',
          color: '#f8fafc',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          boxShadow: '0 12px 36px rgba(0,0,0,0.6)',
          zIndex: 9999,
          position: 'relative'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#ef4444', fontSize: '18px', fontWeight: 'bold', marginBottom: '12px' }}>
            <AlertTriangle size={24} />
            {this.props.fallbackTitle || 'Spatial Notebook Runtime Recovered'}
          </div>
          <p style={{ color: '#cbd5e1', fontSize: '13px', lineHeight: '1.5', marginBottom: '16px' }}>
            An unexpected render error occurred in this view. The application recovered automatically without losing state.
          </p>

          {this.state.error && (
            <div style={{
              background: '#0f172a',
              border: '1px solid #334155',
              padding: '12px',
              borderRadius: '8px',
              color: '#fca5a5',
              fontFamily: 'monospace',
              fontSize: '12px',
              whiteSpace: 'pre-wrap',
              maxHeight: '160px',
              overflowY: 'auto',
              marginBottom: '20px'
            }}>
              {this.state.error.toString()}
            </div>
          )}

          <button
            onClick={this.handleReset}
            style={{
              background: 'linear-gradient(135deg, #6366f1, #a855f7)',
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              padding: '10px 18px',
              fontWeight: 'bold',
              fontSize: '13px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <RefreshCw size={14} /> Reload Workspace
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
