import { Component, ReactNode } from 'react';
import { app, bump } from '../core/app';

// If a window or panel crashes, show what happened and keep the rest of the app running instead of a blank screen.
export class Guard extends Component<{ children: ReactNode; name: string; modal?: boolean }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: any) { return { err: String(e?.message || e) }; }
  componentDidCatch(e: any) { console.error(this.props.name, e); }
  render() {
    if (!this.state.err) return this.props.children;
    const reset = () => { if (this.props.modal) { app.ui.modal = null; bump(); } this.setState({ err: null }); };
    const box = <div className="crash"><b>{this.props.name} hit an error</b><code>{this.state.err}</code><button className="btn" onClick={reset}>{this.props.modal ? 'Close' : 'Try again'}</button></div>;
    return this.props.modal ? <div className="modal" onClick={reset}><div className="mbox" onClick={(e) => e.stopPropagation()}>{box}</div></div> : box;
  }
}
