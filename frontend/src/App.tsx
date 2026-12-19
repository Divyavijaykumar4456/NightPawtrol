import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { getCurrentSession, signOutSession } from './auth';
import { isLocalBackend, isMockMode } from './mode';
import type { RoleSession } from './types';
import ReportPage from './pages/ReportPage';
import StatusPage from './pages/StatusPage';
import PatrolPage from './pages/PatrolPage';
import CoordinatorPage from './pages/CoordinatorPage';
import LoginPage from './pages/LoginPage';
import Garland from './components/Garland';
import Snowfall from './components/Snowfall';
import { initialSnow, saveSnow } from './winter';

function RequireRole({ roles, children }: { roles: Array<'patrol' | 'coordinator'>; children: ReactNode }) {
  const location = useLocation();
  const [session, setSession] = useState<RoleSession | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setSession(undefined);
    getCurrentSession().then((s) => {
      if (alive) setSession(s);
    });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  if (session === undefined) {
    return <div className="card"><p className="loading">Checking sign in...</p></div>;
  }
  if (!session) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (!roles.includes(session.role)) {
    return (
      <div className="card">
        <h2>Wrong account role</h2>
        <p>This page needs a {roles.join(' or ')} account. You are signed in as {session.username} ({session.role}).</p>
        <button
          type="button"
          className="btn secondary"
          onClick={async () => {
            await signOutSession();
            window.location.href = '/login';
          }}
        >
          Sign out
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

function Shell() {
  const [snow, setSnow] = useState(initialSnow);
  const toggleSnow = () => {
    saveSnow(!snow);
    setSnow(!snow);
  };
  return (
    <div className="app">
      {snow && <Snowfall />}
      <header className="topbar">
        <Link to="/" className="brand">
          <svg viewBox="0 0 32 26" aria-hidden="true"><ellipse cx="16" cy="19" rx="7.5" ry="6" /><circle cx="6" cy="12" r="3.2" /><circle cx="12.5" cy="5.5" r="3.4" /><circle cx="19.5" cy="5.5" r="3.4" /><circle cx="26" cy="12" r="3.2" /></svg>
          Night Patrol
        </Link>
        <nav aria-label="Main navigation">
          <NavLink to="/" end>Report</NavLink>
          <NavLink to="/patrol">Patrol</NavLink>
          <NavLink to="/coordinator">Coordinator</NavLink>
        </nav>
        <button type="button" className="snow-switch" role="switch" aria-checked={snow} onClick={toggleSnow}>Snow</button>
      </header>
      <Garland />
      {isMockMode() && (
        <div className="demo-strip">
          Local simulated demo: no AWS calls are made. Seed data, patrols and triage are simulated.
        </div>
      )}
      {isLocalBackend() && (
        <div className="demo-strip">
          Local backup demo: the real backend code runs on this computer with simulated AWS services.
        </div>
      )}
      <main className="page">
        <Routes>
          <Route path="/" element={<ReportPage />} />
          <Route path="/status/:caseId" element={<StatusPage />} />
          <Route path="/patrol" element={<RequireRole roles={['patrol', 'coordinator']}><PatrolPage /></RequireRole>} />
          <Route path="/coordinator" element={<RequireRole roles={['coordinator']}><CoordinatorPage /></RequireRole>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="*" element={<div className="card"><h2>Page not found</h2><Link to="/">Go to the report page</Link></div>} />
        </Routes>
      </main>
      <footer className="footer">
        <p>Dispatch for animal rescue on cold nights. First aid guidance is not veterinary care.</p>
        <p>Map tiles &copy; OpenStreetMap contributors. Leaflet is BSD-2-Clause licensed.</p>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
