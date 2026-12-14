import React from "react";
import { Alert, Button } from "./ui";

class ErrorBoundary extends React.Component {
  state = { error: null };

  // runs when a child throws during render: switches to the fallback UI
  static getDerivedStateFromError(error) {
    return { error };
  }

  // runs after the error is caught: log it (or send to Sentry etc.)
  componentDidCatch(error, info) {
    console.error("ErrorBoundary caught:", error);
    console.error("Component stack:", info.componentStack);
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    // optional custom fallback: <ErrorBoundary fallback={(error, reset) => ...}>
    if (typeof this.props.fallback === "function") {
      return this.props.fallback(error, this.reset);
    }

    return (
      <div className="mx-auto max-w-xl space-y-4 py-10">
        <Alert tone="danger">
          <b>Something went wrong on this page.</b>
          <br />
          {String(error?.message || error)}
        </Alert>
        <div className="flex gap-2">
          <Button variant="outline" onClick={this.reset}>Try again</Button>
          {this.props.onBack && (
            <Button variant="ghost" onClick={() => { this.reset(); this.props.onBack(); }}>
              Go back
            </Button>
          )}
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;