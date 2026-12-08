import { Component, Fragment, type ReactNode } from "react";
import { friendlyError } from "@/lib/errors";
import { QueryBoundaryFallback } from "./QueryBoundaryFallback";

type Props = { children: ReactNode };
type State = { error: Error | null; attempt: number };

/**
 * Scoped error boundary for one screen's data.
 *
 * A failed Convex query (server 500, missing function after a bad deploy)
 * throws during render — without this, one bad query blanks the ENTIRE app
 * through the root boundary. Here only the wrapped screen shows a compact
 * fallback, and "Try again" remounts the subtree (fresh query subscriptions)
 * instead of dropping the whole navigation state.
 */
export class QueryBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <QueryBoundaryFallback
          message={friendlyError(this.state.error)}
          onRetry={() =>
            this.setState((st) => ({ error: null, attempt: st.attempt + 1 }))
          }
        />
      );
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
