import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-8 max-w-2xl rounded-2xl border border-red-300 bg-red-50 p-6 text-sm text-red-950">
          <h2 className="font-semibold text-base">EcoHoods UI Render Recovery</h2>
          <p className="mt-2 font-mono text-xs">{this.state.errorMessage}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
