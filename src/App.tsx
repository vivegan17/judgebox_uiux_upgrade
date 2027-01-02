import { useState, useEffect, useCallback } from 'react';
import { LogOut, Sparkles } from 'lucide-react';
import { api, getToken, setToken } from './api';
import { AppConfig, HelperContext, User } from './types';
import { AuthView } from './components/AuthView';
import { ProblemsView } from './components/ProblemsView';
import { ContestDetailView, ContestsListView } from './components/ContestsView';
import { SubmissionsView } from './components/SubmissionsView';
import { AdminView } from './components/AdminView';
import { HelperDrawer } from './components/HelperDrawer';
import GhostFibers from './components/GhostFibers';
import ClickSpark from './components/ClickSpark';
import { AnchorButton3D, Button3D } from './components/Button3D';

interface ParsedRoute {
  view: 'problems' | 'submissions' | 'contests' | 'contest' | 'admin';
  slug?: string;
  label?: string;
}

function parseHash(): ParsedRoute {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [page, a, b] = parts;
  if (page === 'submissions') return { view: 'submissions' };
  if (page === 'contests') return { view: 'contests' };
  if (page === 'c' && a && b) return { view: 'problems', slug: a, label: b };
  if (page === 'c' && a) return { view: 'contest', slug: a };
  if (page === 'admin') return { view: 'admin' };
  if (page === 'p' && a) return { view: 'problems', slug: a };
  return { view: 'problems' };
}

export function App() {
  const [me, setMe] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [config, setConfig] = useState<AppConfig>({ signup_code_required: false, sandbox: 'native' });
  const [route, setRoute] = useState<ParsedRoute>(parseHash);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [toastVisible, setToastVisible] = useState(false);

  // Local Helper drawer state
  const [helperOpen, setHelperOpen] = useState(false);
  const [helperContext, setHelperContext] = useState<HelperContext | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    setToastVisible(true);
    window.clearTimeout((showToast as any)._t);
    (showToast as any)._t = window.setTimeout(() => setToastVisible(false), 2600);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    const cfg = await api<AppConfig>('/api/config').catch(() => ({ signup_code_required: false, sandbox: 'native' }));
    setConfig(cfg);
  }, []);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let active = true;
    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    api<User>('/api/me')
      .then(async (user) => {
        if (!active) return;
        setMe(user);
        await loadWorkspaceData();
      })
      .catch(() => {
        if (!active) return;
        setToken(null);
        setMe(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (me && !me.is_admin && route.view === 'admin') {
      location.hash = '#/';
      showToast('Admin access required.');
    }
  }, [me, route.view, showToast]);

  const handleAuthenticated = useCallback(async (user: User) => {
    setMe(user);
    if (!user.is_admin && parseHash().view === 'admin') {
      location.hash = '#/';
    }
    await loadWorkspaceData();
    showToast(`Signed in as ${user.username}.`);
  }, [loadWorkspaceData, showToast]);

  const handleLogout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    setMe(null);
    setHelperOpen(false);
    setHelperContext(null);
    location.hash = '#/';
    showToast('Signed out.');
  }, [showToast]);

  const isContestProblem = Boolean(route.view === 'problems' && route.label);
  const activeNav = route.view === 'contest' || route.view === 'contests' || isContestProblem
    ? 'contests'
    : route.view === 'submissions'
      ? 'submissions'
      : route.view === 'admin'
        ? 'admin'
        : 'problems';

  return (
    <ClickSpark
      sparkColor={['#0284C7', '#0EA5E9', '#38BDF8', '#7DD3FC']}
      shape="line"
      sparkCount={8}
      sparkSize={14}
      sparkWidth={2.2}
      sparkRadius={30}
      duration={500}
      glow={0.35}
      ring={true}
      onlyInteractive={true}
    >
      <div className="app-shell">
        <div className="ghost-fibers-bg" aria-hidden="true">
          <GhostFibers
            glowColor="#0EA5E9"
            secondaryColor="#7DD3FC"
            lineColor="#0284C7"
            lightMode={true}
            brightness={0.68}
            vignette={0.18}
            grain={0.03}
            layers={3}
            twist={1.2}
            threads={72}
            fiberStyle="dots"
            depthOfField={0.85}
            hoverEffect="focus"
            intro={true}
            mouseInteraction={true}
            spread={1.25}
            thickness={1.35}
            mouseStrength={0.5}
            pulseOnClick={true}
          />
        </div>
        <div className="scene3d-scrim" aria-hidden="true" />

      {!authChecked ? (
        <div className="route-layer auth-loading">
          <div className="panel surface-card">
            <span className="logo" aria-label="JudgeBox">
              <svg className="waveform-logo" viewBox="0 0 42 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2 10C6 10 7 4 11 4C15 4 16 16 21 16C26 16 27 4 31 4C35 4 36 10 40 10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <span>Judge</span>Box
            </span>
          </div>
        </div>
      ) : !me ? (
        <div className="route-layer">
          <AuthView onAuthenticated={handleAuthenticated} />
        </div>
      ) : (
        <>
          <header className="glass-header">
            <a href="#/" className="logo" aria-label="JudgeBox">
              <svg className="waveform-logo" viewBox="0 0 42 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2 10C6 10 7 4 11 4C15 4 16 16 21 16C26 16 27 4 31 4C35 4 36 10 40 10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <span>Judge</span>Box
            </a>
            <nav id="nav" aria-label="Primary navigation">
              <AnchorButton3D href="#/" variant="nav" active={activeNav === 'problems'}>
                Problems
              </AnchorButton3D>
              <AnchorButton3D href="#/submissions" variant="nav" active={activeNav === 'submissions'}>
                Submissions
              </AnchorButton3D>
              <AnchorButton3D href="#/contests" variant="nav" active={activeNav === 'contests'}>
                Contests
              </AnchorButton3D>
              {me.is_admin && (
                <AnchorButton3D href="#/admin" variant="nav" active={activeNav === 'admin'}>
                  Admin
                </AnchorButton3D>
              )}
            </nav>

            <div className="header-right">
              <span id="who" className="user-tag">{me.username}</span>
              <Button3D
                variant="ghost"
                className="logout-btn"
                onClick={handleLogout}
                title="Log out"
              >
                <LogOut size={13} />
                <span>Log out</span>
              </Button3D>
            </div>
          </header>

          <div className={`route-layer ${helperOpen ? 'with-helper' : ''}`}>
            {route.view === 'submissions' && <SubmissionsView onToast={showToast} />}
            {route.view === 'contests' && <ContestsListView onToast={showToast} />}
            {route.view === 'contest' && route.slug && (
              <ContestDetailView slug={route.slug} currentUsername={me.username} onToast={showToast} />
            )}
            {route.view === 'admin' && me.is_admin && <AdminView onToast={showToast} />}
            {route.view === 'problems' && (
              <ProblemsView
                username={me.username}
                config={config}
                problemSlug={isContestProblem ? null : route.slug}
                contestSlug={isContestProblem ? route.slug : null}
                contestLabel={isContestProblem ? route.label : null}
                onToast={showToast}
                onHelperContext={setHelperContext}
              />
            )}
          </div>

          {!helperOpen && (
            <Button3D
              variant="fab"
              className="helper-fab"
              onClick={() => setHelperOpen(true)}
              aria-label="Open Helper"
            >
              <span>Helper</span>
            </Button3D>
          )}

          <HelperDrawer
            open={helperOpen}
            onClose={() => setHelperOpen(false)}
            context={route.view === 'problems' ? helperContext : null}
          />
        </>
      )}

      <div id="toast" className={toastVisible ? 'show' : ''} role="status">
        {toastMsg}
      </div>
      </div>
    </ClickSpark>
  );
}
