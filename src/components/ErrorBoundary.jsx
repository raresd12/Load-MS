import { Component } from "react";
import { downloadBackupFile } from "../lib/backupFile.js";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, copyMessage: "" };
    this.saveCopy = this.saveCopy.bind(this);
  }

  static getDerivedStateFromError(error) {
    // Track a boolean so even falsy thrown values (throw null) show the fallback.
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("[RPE Tracker] Uncaught render error:", error, errorInfo);
  }

  // When reloading does not help, Settings cannot be reached: the workouts can
  // still be taken out from here.
  saveCopy() {
    const result = downloadBackupFile();
    this.setState({ copyMessage: result.ok ? "Copy saved. Keep the file somewhere safe." : result.error });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
        <div className="card w-full max-w-md p-5">
          <p className="label mb-0 text-bad">
            Something went wrong
          </p>
          <h1 className="mt-2 text-[22px] font-semibold text-text-1">The app hit an error</h1>
          <p className="mt-3 text-sm leading-6 text-text-2">
            Reloading usually fixes it. Your workouts are saved on this device, and you can
            save a copy of them first.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn btn-primary mt-4 w-full"
          >
            Reload App
          </button>
          <button type="button" onClick={this.saveCopy} className="btn btn-secondary mt-2 w-full">
            Save a copy
          </button>
          {this.state.copyMessage && (
            <p role="status" className="mt-2 text-sm font-medium text-text-1">
              {this.state.copyMessage}
            </p>
          )}
          <details className="card-inset mt-4 px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-text-2">
              Technical details
            </summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-text-2">
              {String(this.state.error?.stack ?? this.state.error)}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}
