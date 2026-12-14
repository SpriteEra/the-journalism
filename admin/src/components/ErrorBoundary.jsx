import React from "react";
import { Alert, Button } from "./ui";

class ErrorBoundary extends React.Component {
  state = { error: null, componentStack: "", time: "", copied: false };

  // runs when a child throws during render: switches to the fallback UI
  static getDerivedStateFromError(error) {
    return { error, time: new Date().toLocaleString(), copied: false };
  }

  // keep the component stack so it can be shown on screen
  componentDidCatch(_error, info) {
    this.setState({ componentStack: info.componentStack || "" });
  }

  reset = () => this.setState({ error: null, componentStack: "", time: "", copied: false });

  report() {
    const { error, componentStack, time } = this.state;
    return [
      `Error: ${error?.message || error}`,
      `Time: ${time}`,
      `Page: ${window.location.href}`,
      `Browser: ${navigator.userAgent}`,
      "",
      "Stack:",
      String(error?.stack || "not available").split("\n").slice(0, 10).join("\n"),
      "",
      "Component stack:",
      componentStack.trim().split("\n").slice(0, 12).join("\n"),
    ].join("\n");
  }

  copy = async () => {
    try {
      await navigator.clipboard.writeText(this.report());
      this.setState({ copied: true });
    } catch {
      // clipboard blocked: the text stays on screen and can be selected by hand
    }
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;

    // optional custom fallback: <ErrorBoundary fallback={(error, reset) => ...}>
    if (typeof this.props.fallback === "function") {
      return this.props.fallback(error, this.reset);
    }

    return (
      <div className="mx-auto max-w-3xl space-y-4 px-3 py-10">
        <Alert tone="danger">
          <b>Something went wrong on this page.</b>
          <br />
          {String(error?.message || error)}
        </Alert>

        <p className="text-sm text-fg-muted">
          Please press “Copy error details” and send it to the support team, or send a photo of this screen.
        </p>

        <pre className="max-h-96 select-all overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-surface-2 p-3 text-xs text-fg">
          {this.report()}
        </pre>

        <div className="flex flex-wrap gap-2">
          <Button onClick={this.copy}>{copied ? "Copied" : "Copy error details"}</Button>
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