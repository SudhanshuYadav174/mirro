import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft,
  ArrowUpRight,
  Plus,
  LayoutGrid,
  FolderOpen,
  ChevronDown,
  ChevronRight,
  Check,
  Cloud,
  CloudOff,
  Wifi,
  Users,
  Share2,
  Sparkles,
  MessageCircle,
  History,
  Download,
  Bell,
  MoreHorizontal,
  X,
  Search,
  Menu,
  LogOut,
  Copy,
  CheckCircle2,
  Clock,
  StickyNote,
  Workflow,
  FileText,
  Layers,
  AtSign,
  Send,
  PanelRightClose,
  Globe,
  Lock,
  UserRound,
  Mic,
  LoaderCircle,
  SquarePen,
  Presentation,
  MousePointer2,
  ShieldCheck,
  Grid2X2,
  TriangleAlert,
} from 'lucide-react';
import { api, getSession, saveSession, go } from './api';
import { useBoardSync } from './sync';
import Canvas from './Canvas';
import { exportObjects } from './export';
import './style.css';

const initials = (n) =>
  (n || 'Guest')
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join('');
const roles = { owner: 'Owner', editor: 'Editor', commenter: 'Commenter', viewer: 'Viewer' };
const canEdit = (r) => r === 'owner' || r === 'editor';
const canComment = (r) => r !== 'viewer';
const formatDate = (t) =>
  new Date(t).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const Brand = ({ small = false }) => (
  <div className={'brand ' + (small ? 'small' : '')}>
    <span className="brand-mark">
      <span />
      <span />
      <span />
    </span>
    {!small && (
      <strong>
        mirro<span>.</span>
      </strong>
    )}
  </div>
);
const Avatar = ({ name, color = '#7762df', size = 32 }) => (
  <span
    className="avatar"
    title={name}
    style={{ background: color, width: size, height: size, fontSize: size * 0.36 }}
  >
    {initials(name)}
  </span>
);
function Btn({
  icon: Icon,
  children,
  onClick,
  variant = 'secondary',
  disabled = false,
  title,
  type = 'button',
  className = '',
}) {
  return (
    <button
      className={variant + ' button ' + className}
      onClick={onClick}
      disabled={disabled}
      title={title}
      type={type}
    >
      {Icon && <Icon size={17} strokeWidth={2} />}
      {children}
    </button>
  );
}
function IconBtn({ icon: Icon, label, onClick, active = false, disabled = false, children }) {
  return (
    <button
      className={'header-icon ' + (active ? 'active' : '')}
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon size={20} strokeWidth={1.85} />
      {children}
    </button>
  );
}
function Modal({ title, children, onClose }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <IconBtn icon={X} label="Close dialog" onClick={onClose} />
        </header>
        {children}
      </section>
    </div>
  );
}
function Loading({ text = 'Opening your workspace…' }) {
  return (
    <div className="loading-screen">
      <Brand />
      <LoaderCircle className="spin" size={28} />
      <p>{text}</p>
    </div>
  );
}
function Welcome({ onSession }) {
  const [mode, setMode] = useState(''),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [otp, setOtp] = useState(''),
    [notice, setNotice] = useState(''),
    [resendAt, setResendAt] = useState(0),
    [clock, setClock] = useState(Date.now()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (mode !== 'verify') return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mode]);
  async function demo() {
    setBusy(true);
    setError('');
    try {
      const s = await api('/demo', { method: 'POST', body: { name: name || 'Guest designer' } });
      onSession(s);
      go('/board/' + s.board_id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function auth(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setNotice('');
      const s = await api('/auth/' + mode, {
        method: 'POST',
        body: { name, email, password, otp },
      });
      if (s.verification_required) {
        setEmail(s.email || email);
        setOtp('');
        setMode('verify');
        setResendAt(Date.now() + 30_000);
        setClock(Date.now());
        return;
      }
      if (!s.token) throw new Error('Authentication could not be completed');
      onSession(s);
      go('/');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function resendCode() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/auth/resend', { method: 'POST', body: { email } });
      setNotice('A new verification code was requested. Check your inbox and spam folder.');
      setResendAt(Date.now() + 30_000);
      setClock(Date.now());
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="welcome-page">
      <header className="welcome-header">
        <Brand />
        <div>
          <Btn
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign in
          </Btn>
          <Btn
            variant="primary"
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Get started
          </Btn>
        </div>
      </header>
      <main className="welcome-main">
        <section className="welcome-copy">
          <span className="eyebrow">
            <span className="tiny-spark">
              <Sparkles size={15} />
            </span>{' '}
            A canvas for every idea
          </span>
          <h1>
            Work together.
            <br />
            <span>Think bigger.</span>
          </h1>
          <p>
            Make space for your team's best ideas. Brainstorm, diagram, and collaborate on an
            infinite whiteboard with real-time editing and an AI facilitator.
          </p>
          <div className="welcome-actions">
            <Btn variant="primary" icon={ArrowUpRight} onClick={demo} disabled={busy}>
              {busy ? 'Opening canvas…' : 'Try the live whiteboard'}
            </Btn>
            <Btn onClick={() => setMode('register')}>Create an account</Btn>
          </div>
          <div className="welcome-trust">
            <span>
              <Wifi size={15} /> Live collaboration
            </span>
            <span>
              <ShieldCheck size={15} /> Role-based sharing
            </span>
            <span>
              <Sparkles size={15} /> AI-powered
            </span>
          </div>
          {error && !mode && <p className="error">{error}</p>}
        </section>
        <section className="welcome-preview" aria-label="Whiteboard overview">
          <div className="preview-head">
            <Brand small />
            <div>
              <b>Team brainstorm</b>
              <small>Product workspace</small>
            </div>
            <div className="preview-avatars">
              <Avatar name="Maya" color="#e38b70" size={28} />
              <Avatar name="Alex" color="#559f93" size={28} />
              <Avatar name="You" size={28} />
            </div>
            <span className="preview-share">
              <Share2 size={14} />
              Share
            </span>
          </div>
          <div className="preview-grid">
            <div className="preview-rail">
              {[MousePointer2, StickyNote, Workflow, SquarePen, Layers].map((I, i) => (
                <I key={i} size={20} />
              ))}
            </div>
            <div className="preview-frame">
              <b>Ideas for our next sprint</b>
              <div className="preview-sticky one">
                Make onboarding effortless<span>✨</span>
              </div>
              <div className="preview-sticky two">Explore faster search</div>
              <div className="preview-sticky three">Build with customer feedback</div>
              <div className="preview-sticky four">Improve mobile experience</div>
            </div>
            <div className="preview-ai">
              <Sparkles size={18} />
              <div>
                <strong>Mirro AI</strong>
                <small>4 notes → 2 themes</small>
              </div>
              <CheckCircle2 size={17} />
            </div>
            <div className="fake-cursor">
              <MousePointer2 size={20} fill="#14a387" />
              <b>Alex</b>
            </div>
          </div>
        </section>
      </main>
      <footer className="welcome-footer">
        <span>Made for teams that think visually.</span>
        <span>Infinite canvas · Offline-ready · Real-time sync</span>
      </footer>
      {mode && (
        <Modal
          title={
            mode === 'verify'
              ? 'Verify your email'
              : mode === 'register'
                ? 'Create your account'
                : 'Welcome back'
          }
          onClose={() => {
            setMode('');
            setError('');
            setNotice('');
          }}
        >
          <form className="modal-form" onSubmit={auth}>
            {mode === 'verify' ? (
              <>
                <p className="verification-copy">
                  Enter the six-digit code sent to <strong>{email}</strong>. Check your spam folder
                  if you don't see it.
                </p>
                <label>
                  Verification code
                  <input
                    required
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="otp-input"
                  />
                </label>
                {notice && (
                  <p className="verification-notice" role="status">
                    {notice}
                  </p>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <Btn type="submit" variant="primary" disabled={busy || otp.length !== 6}>
                  {busy ? 'Verifying…' : 'Verify & continue'}
                </Btn>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy || clock < resendAt}
                  onClick={resendCode}
                >
                  {clock < resendAt
                    ? 'Resend in ' + Math.ceil((resendAt - clock) / 1000) + 's'
                    : 'Resend verification code'}
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setNotice('');
                    setOtp('');
                  }}
                >
                  Back to sign in
                </button>
              </>
            ) : (
              <>
                {mode === 'register' && (
                  <label>
                    Name
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                    />
                  </label>
                )}
                <label>
                  Email
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </label>
                <label>
                  Password
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                  />
                </label>
                {error && <p className="error">{error}</p>}
                <Btn type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
                </Btn>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setMode(mode === 'login' ? 'register' : 'login');
                    setError('');
                  }}
                >
                  {mode === 'login'
                    ? 'New here? Create an account'
                    : 'Already have an account? Sign in'}
                </button>
              </>
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}
function Dashboard({ session, onLogout }) {
  const [data, setData] = useState({ workspaces: [], boards: [] }),
    [loading, setLoading] = useState(true),
    [wid, setWid] = useState('all'),
    [query, setQuery] = useState(''),
    [modal, setModal] = useState(null),
    [name, setName] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [side, setSide] = useState(false);
  const refresh = () =>
    api('/workspaces', { token: session.token })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  useEffect(() => {
    refresh();
  }, [session.token]);
  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (modal.kind === 'workspace') {
        const w = await api('/workspaces', {
          token: session.token,
          method: 'POST',
          body: { name },
        });
        await refresh();
        setWid(w.id);
        setModal(null);
      } else {
        let target = wid === 'all' ? data.workspaces[0]?.id : wid;
        if (!target) {
          target = (
            await api('/workspaces', {
              token: session.token,
              method: 'POST',
              body: { name: 'My workspace' },
            })
          ).id;
        }
        const b = await api('/workspaces/' + target + '/boards', {
          token: session.token,
          method: 'POST',
          body: { name: name || 'Untitled board', template: modal.template },
        });
        go('/board/' + b.id);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const open = (kind, template) => {
    setName(
      template === 'retro' ? 'Sprint retrospective' : template === 'journey' ? 'User journey' : '',
    );
    setError('');
    setModal({ kind, template });
  };
  const boards = data.boards.filter(
    (b) =>
      (wid === 'all' || b.workspace_id === wid) &&
      b.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="dashboard">
      <aside className={'dashboard-sidebar ' + (side ? 'mobile-open' : '')}>
        <Brand />
        <div className="sidebar-label">WORKSPACE</div>
        <button
          className={'nav-item ' + (wid === 'all' ? 'selected' : '')}
          onClick={() => {
            setWid('all');
            setSide(false);
          }}
        >
          <LayoutGrid size={19} /> All boards
        </button>
        {data.workspaces.map((w) => (
          <button
            className={'nav-item ' + (wid === w.id ? 'selected' : '')}
            key={w.id}
            onClick={() => {
              setWid(w.id);
              setSide(false);
            }}
          >
            <FolderOpen size={18} />
            {w.name}
          </button>
        ))}
        <button className="nav-item add-workspace" onClick={() => open('workspace')}>
          <Plus size={18} /> New workspace
        </button>
        <div className="sidebar-bottom">
          <Avatar name={session.user?.name} />
          <div>
            <b>{session.user?.name}</b>
            <small>{session.user?.email || 'Guest workspace'}</small>
          </div>
          <IconBtn icon={LogOut} label="Sign out" onClick={onLogout} />
        </div>
      </aside>
      <main className="dashboard-main">
        <header className="dash-header">
          <button
            className="mobile-menu header-icon"
            onClick={() => setSide(!side)}
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <div className="search-field">
            <Search size={18} />
            <input
              placeholder="Search boards"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search boards"
            />
          </div>
          <Btn variant="primary" icon={Plus} onClick={() => open('board')}>
            New board
          </Btn>
        </header>
        <div className="dash-content">
          <div className="greeting">
            <div>
              <p className="eyebrow">YOUR WORKSPACE</p>
              <h1>Good to see you, {session.user?.name?.split(' ')[0] || 'there'}.</h1>
              <p>Bring your ideas together, one board at a time.</p>
            </div>
            <div className="greeting-art">
              <span />
              <span />
              <span />
              <Sparkles size={32} />
            </div>
          </div>
          <h2>Start with a template</h2>
          <div className="template-grid">
            {[
              ['Blank canvas', Grid2X2, 'blank'],
              ['Sprint retrospective', StickyNote, 'retro'],
              ['User journey', Workflow, 'journey'],
            ].map(([label, Icon, key]) => (
              <button className="template-card" key={key} onClick={() => open('board', key)}>
                <div className={'template-visual ' + key}>
                  <Icon size={36} />
                  {key !== 'blank' && (
                    <div className="mini-notes">
                      <i />
                      <i />
                      <i />
                    </div>
                  )}
                </div>
                <strong>{label}</strong>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
          <div className="section-heading">
            <h2>
              {wid === 'all'
                ? 'Recent boards'
                : data.workspaces.find((w) => w.id === wid)?.name || 'Boards'}
            </h2>
            <span>{boards.length} boards</span>
          </div>
          {error && !modal && <p className="error">{error}</p>}
          {loading ? (
            <p className="muted">Loading boards…</p>
          ) : (
            <div className="board-grid">
              {boards.map((b, i) => (
                <button className="board-card" key={b.id} onClick={() => go('/board/' + b.id)}>
                  <div className={'board-thumb pattern-' + (i % 3)}>
                    <div className="thumb-note a" />
                    <div className="thumb-note b" />
                    <div className="thumb-note c" />
                    <div className="thumb-line" />
                  </div>
                  <div className="board-card-info">
                    <div>
                      <b>{b.name}</b>
                      <small>
                        {roles[b.role]} · {formatDate(b.updated)}
                      </small>
                    </div>
                    <MoreHorizontal size={20} />
                  </div>
                </button>
              ))}
              <button className="new-board-card" onClick={() => open('board')}>
                <Plus size={25} />
                <strong>Create a board</strong>
              </button>
            </div>
          )}
        </div>
      </main>
      {modal && (
        <Modal
          title={modal.kind === 'workspace' ? 'New workspace' : 'Create a board'}
          onClose={() => setModal(null)}
        >
          <form className="modal-form" onSubmit={create}>
            <label>
              {modal.kind === 'workspace' ? 'Workspace name' : 'Board name'}
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={modal.kind === 'workspace' ? 'Design team' : 'Untitled board'}
                required={modal.kind === 'workspace'}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <Btn variant="primary" type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create'}
            </Btn>
          </form>
        </Modal>
      )}
    </div>
  );
}
function Join({ code, onSession, session }) {
  const [name, setName] = useState(session?.user?.name || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function join(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const s = await api('/join/' + code, {
        token: session?.token,
        method: 'POST',
        body: { name },
      });
      onSession(s);
      go('/board/' + s.board_id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="join-screen">
      <Brand />
      <section className="join-card">
        <div className="share-illustration">
          <Users size={37} />
        </div>
        <h1>You've been invited</h1>
        <p>Join the shared Mirro board to collaborate with your team.</p>
        <form className="modal-form" onSubmit={join}>
          <label>
            Your display name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </label>
          {error && <p className="error">{error}</p>}
          <Btn type="submit" variant="primary" disabled={busy}>
            {busy ? 'Joining…' : 'Join board'}
          </Btn>
        </form>
        <button className="text-button" onClick={() => go('/')}>
          Back to Mirro
        </button>
      </section>
    </div>
  );
}
function BoardLoader({ boardId, session, onSession }) {
  const [meta, setMeta] = useState(null),
    [error, setError] = useState('');
  const query = new URLSearchParams(location.search),
    hash = new URLSearchParams(location.hash.slice(1));
  const token =
    query.get('token') ||
    query.get('access_token') ||
    query.get('auth') ||
    hash.get('token') ||
    session?.token;
  useEffect(() => {
    if (!token) {
      setError('Sign in or open a valid share link to view this board.');
      return;
    }
    const cache = 'mirro-meta:' + boardId + ':' + token.slice(0, 16);
    api('/boards/' + boardId, { token })
      .then((data) => {
        setMeta(data);
        localStorage.setItem(cache, JSON.stringify(data));
        if (token !== session?.token) {
          const s = { token, user: data.user };
          onSession(s);
          history.replaceState({}, '', location.pathname);
        }
      })
      .catch((e) => {
        try {
          const m = JSON.parse(localStorage.getItem(cache));
          if (m && !navigator.onLine) {
            setMeta(m);
            return;
          }
        } catch {}
        setError(e.message);
      });
  }, [boardId, token]);
  if (error)
    return (
      <div className="join-screen">
        <Brand />
        <section className="join-card">
          <Lock size={36} />
          <h1>Board unavailable</h1>
          <p>{error}</p>
          <Btn onClick={() => go('/')}>Back to workspace</Btn>
        </section>
      </div>
    );
  if (!meta) return <Loading text="Connecting to your board…" />;
  return <Board key={boardId + token} boardId={boardId} token={token} meta={meta} />;
}
function Board({ boardId, token, meta }) {
  const [name, setName] = useState(meta.name),
    [panel, setPanel] = useState(''),
    [selection, setSelection] = useState([]),
    [comments, setComments] = useState([]),
    [jobs, setJobs] = useState([]),
    [versions, setVersions] = useState([]),
    [notifs, setNotifs] = useState([]),
    [toast, setToast] = useState(''),
    [share, setShare] = useState(false),
    [shareRole, setShareRole] = useState('editor'),
    [shareLink, setShareLink] = useState(''),
    [members, setMembers] = useState(meta.members || []),
    [exportMenu, setExportMenu] = useState(false),
    [more, setMore] = useState(false),
    [prompt, setPrompt] = useState(''),
    [commentText, setCommentText] = useState(''),
    [reply, setReply] = useState(null),
    [commentObject, setCommentObject] = useState(''),
    [historyName, setHistoryName] = useState(''),
    [busy, setBusy] = useState(false),
    [voice, setVoice] = useState(false),
    [paused, setPaused] = useState(false),
    [renaming, setRenaming] = useState(false),
    [restore, setRestore] = useState(null);
  const canvas = useRef(null),
    initiated = useRef(new Set()),
    toastTimer = useRef(null),
    recognition = useRef(null);
  const run = (path, opts = {}) => api('/boards/' + boardId + path, { token, ...opts });
  const notify = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4200);
  };
  const refreshComments = () =>
    run('/comments')
      .then((x) => setComments(x.comments))
      .catch(() => {});
  const refreshJobs = () =>
    run('/ai')
      .then((x) => setJobs(x.jobs))
      .catch(() => {});
  const refreshHistory = () =>
    run('/history')
      .then((x) => setVersions(x.versions))
      .catch(() => {});
  const refreshNotifs = () =>
    api('/notifications', { token })
      .then((x) => setNotifs(x.notifications))
      .catch(() => {});
  const completeJob = (e) => {
    if (!initiated.current.has(e.id)) return;
    initiated.current.delete(e.id);
    if (e.state === 'done') {
      notify('AI result added to the canvas');
      const ids = e.result?.created_ids;
      if (ids?.length) setTimeout(() => canvas.current?.focus(ids), 300);
    } else if (e.state === 'failed') notify(e.error || 'AI task failed');
  };
  const event = (e) => {
    if (e.type === 'comments') refreshComments();
    if (e.type === 'notification') refreshNotifs();
    if (e.type === 'board') setName(e.name);
    if (e.type === 'error') notify(e.error);
    if (e.type === 'job') {
      setJobs((prev) => [
        { ...prev.find((j) => j.id === e.id), ...e },
        ...prev.filter((j) => j.id !== e.id),
      ]);
      if (e.state === 'done') {
        refreshHistory();
        completeJob(e);
      }
      if (e.state === 'failed') completeJob(e);
    }
  };
  const sync = useBoardSync(boardId, token, meta.role, event);
  const edit = canEdit(sync.role),
    commentAllowed = canComment(sync.role);
  useEffect(() => {
    refreshComments();
    refreshJobs();
    refreshHistory();
    refreshNotifs();
    const interval = setInterval(() => {
      refreshJobs();
      refreshNotifs();
    }, 4000);
    return () => clearInterval(interval);
  }, [boardId, token]);
  useEffect(() => {
    if (panel === 'history') refreshHistory();
    if (panel === 'comments') {
      refreshComments();
      run('')
        .then((x) => setMembers(x.members))
        .catch(() => {});
    }
    if (panel === 'notifications') refreshNotifs();
  }, [panel]);
  useEffect(() => {
    if (share)
      run('')
        .then((x) => setMembers(x.members))
        .catch(() => {});
  }, [share]);
  const select = (ids) => {
    setSelection(ids);
    if (ids.length === 1) {
      setCommentObject(ids[0]);
      setReply(null);
    }
  };
  const toggle = (p) => setPanel((current) => (current === p ? '' : p));
  const openComment = (id) => {
    setCommentObject(id);
    setSelection([id]);
    setPanel('comments');
    setReply(null);
  };
  async function task(kind) {
    if (!edit) return;
    try {
      let ids = selection.filter((id) =>
        sync.objects.some((o) => o.id === id && o.type === 'sticky'),
      );
      const body = {
        kind,
        prompt,
        ...(kind === 'cluster'
          ? {
              ids: ids.length
                ? ids
                : sync.objects.filter((o) => o.type === 'sticky').map((o) => o.id),
            }
          : {}),
      };
      const j = await run('/ai', { method: 'POST', body });
      initiated.current.add(j.id);
      setJobs((prev) => [
        prev.find((x) => x.id === j.id) || j,
        ...prev.filter((x) => x.id !== j.id),
      ]);
      setPanel('ai');
      notify('AI task queued');
      const current = await run('/ai/' + j.id);
      setJobs((prev) => [current, ...prev.filter((x) => x.id !== j.id)]);
      if (['done', 'failed'].includes(current.state)) completeJob(current);
    } catch (e) {
      notify(e.message);
    }
  }
  async function makeShare() {
    setBusy(true);
    try {
      const r = await run('/share', { method: 'POST', body: { role: shareRole } });
      const link = location.origin + r.path;
      setShareLink(link);
      try {
        await navigator.clipboard.writeText(link);
        notify('Share link copied');
      } catch {
        notify('Share link created');
      }
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function rename() {
    setRenaming(false);
    if (!name.trim()) return setName(meta.name);
    try {
      await run('', { method: 'PATCH', body: { name } });
    } catch (e) {
      notify(e.message);
    }
  }
  async function postComment(e) {
    e.preventDefault();
    if (!commentText.trim() || !commentObject) return;
    try {
      await run('/comments', {
        method: 'POST',
        body: { object_id: commentObject, text: commentText, parent_id: reply },
      });
      setCommentText('');
      setReply(null);
      refreshComments();
    } catch (e) {
      notify(e.message);
    }
  }
  async function saveVersion() {
    try {
      await run('/history', { method: 'POST', body: { label: historyName || 'Saved checkpoint' } });
      setHistoryName('');
      refreshHistory();
      notify('Checkpoint saved');
    } catch (e) {
      notify(e.message);
    }
  }
  async function restoreVersion() {
    try {
      await run('/history/' + restore.id + '/restore', { method: 'POST', body: {} });
      notify('Version restored');
      setRestore(null);
      refreshHistory();
      setTimeout(() => canvas.current?.fit(), 250);
    } catch (e) {
      notify(e.message);
    }
  }
  function voiceToggle() {
    if (voice) {
      recognition.current?.stop();
      return;
    }
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) {
      notify('Voice input requires a browser with speech recognition support, such as Chrome.');
      return;
    }
    try {
      const rec = new Speech();
      recognition.current = rec;
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.onstart = () => setVoice(true);
      rec.onend = () => setVoice(false);
      rec.onerror = () => {
        setVoice(false);
        notify('Microphone unavailable. Check browser permissions.');
      };
      rec.onresult = (e) => {
        canvas.current?.addSticky(e.results[0][0].transcript);
        notify('Voice note added');
      };
      rec.start();
    } catch {
      notify('Unable to start microphone');
    }
  }
  const people = sync.presence.length
    ? sync.presence
    : [{ id: meta.user.id, name: meta.user.name, color: '#7762df' }];
  const activeJobs = jobs.filter((j) => j.state === 'running' || j.state === 'queued');
  const object = sync.objects.find((o) => o.id === commentObject);
  const threads = comments.filter((c) => c.object_id === commentObject && !c.parent_id);
  const unread = notifs.filter((n) => !n.read).length;
  return (
    <div className="board-app">
      <header className="board-header">
        <div className="board-brand">
          <button
            className="back-board header-icon"
            title="Back to workspace"
            aria-label="Back to workspace"
            onClick={() => go('/')}
          >
            <ArrowLeft size={20} />
          </button>
          <Brand small />
          <span className="header-divider" />
          <div className="board-title">
            {renaming ? (
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={rename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rename();
                }}
                aria-label="Board name"
              />
            ) : (
              <button className="title-button" onClick={() => edit && setRenaming(true)}>
                {name}
                <ChevronDown size={14} />
              </button>
            )}
            <small>{roles[sync.role] || 'Connecting'} · Shared board</small>
          </div>
        </div>
        <div className="board-status">
          <span
            className={'sync-status ' + sync.status}
            title={
              sync.status === 'synced'
                ? 'All changes saved'
                : sync.status === 'offline'
                  ? 'Offline · edits cached'
                  : sync.status
            }
          >
            {sync.status === 'offline' ? (
              <CloudOff size={17} />
            ) : sync.status === 'synced' ? (
              <Cloud size={17} />
            ) : (
              <LoaderCircle size={16} className="spin" />
            )}
            <span>
              {sync.status === 'synced'
                ? 'All changes saved'
                : sync.status === 'offline'
                  ? 'Offline · edits cached'
                  : sync.status === 'saving'
                    ? 'Saving…'
                    : sync.status === 'denied'
                      ? 'Access denied'
                      : 'Connecting…'}
            </span>
          </span>
        </div>
        <div className="board-actions">
          <div className="avatar-stack" title={people.map((p) => p.name).join(', ')}>
            {people.slice(0, 4).map((p, i) => (
              <Avatar key={p.client_id || p.id + i} name={p.name} color={p.color} size={30} />
            ))}
            {people.length > 4 && <span className="avatar more-avatar">+{people.length - 4}</span>}
          </div>
          <Btn
            icon={Share2}
            variant="primary"
            onClick={() => setShare(true)}
            className="share-button"
          >
            Share
          </Btn>
          <span className="header-divider" />
          <IconBtn
            icon={MessageCircle}
            label="Comments"
            active={panel === 'comments'}
            onClick={() => toggle('comments')}
          />
          <IconBtn
            icon={History}
            label="Version history"
            active={panel === 'history'}
            onClick={() => toggle('history')}
          />
          <div className="dropdown-wrap">
            <IconBtn
              icon={Download}
              label="Export board"
              active={exportMenu}
              onClick={() => setExportMenu(!exportMenu)}
            />
            {exportMenu && (
              <div className="dropdown">
                {['png', 'svg', 'pdf'].map((f) => (
                  <button
                    key={f}
                    onClick={async () => {
                      setExportMenu(false);
                      try {
                        await exportObjects(sync.objects, f, name);
                        notify('Export downloaded');
                      } catch {
                        notify('Export failed');
                      }
                    }}
                  >
                    Export as {f.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
          <IconBtn
            icon={Bell}
            label="Notifications"
            active={panel === 'notifications'}
            onClick={() => toggle('notifications')}
          >
            {unread > 0 && <span className="notification-dot">{unread}</span>}
          </IconBtn>
          <Btn
            icon={Sparkles}
            variant={panel === 'ai' ? 'ai-button active' : 'ai-button'}
            onClick={() => toggle('ai')}
            className="ai-trigger"
          >
            Mirro AI{activeJobs.length > 0 && <span className="job-indicator" />}
          </Btn>
          <div className="dropdown-wrap">
            <IconBtn
              icon={MoreHorizontal}
              label="More actions"
              active={more}
              onClick={() => setMore(!more)}
            />
            {more && (
              <div className="dropdown">
                <button
                  onClick={() => {
                    setMore(false);
                    const state = sync.live.current?.toggleOffline();
                    setPaused(state);
                    notify(state ? 'Offline mode: edits saved locally' : 'Reconnecting…');
                  }}
                >
                  {paused ? 'Reconnect' : 'Work offline'}
                </button>
                <button
                  onClick={() => {
                    setMore(false);
                    toggle('history');
                  }}
                >
                  Version history
                </button>
                <button
                  onClick={() => {
                    setMore(false);
                    toggle('notifications');
                  }}
                >
                  Notifications
                </button>
                <button
                  onClick={() => {
                    setMore(false);
                    toggle('comments');
                  }}
                >
                  Comments
                </button>
                {['png', 'svg', 'pdf'].map((f) => (
                  <button
                    key={f}
                    onClick={async () => {
                      setMore(false);
                      try {
                        await exportObjects(sync.objects, f, name);
                        notify('Export downloaded');
                      } catch {
                        notify('Export failed');
                      }
                    }}
                  >
                    Export as {f.toUpperCase()}
                  </button>
                ))}
                <button onClick={() => go('/')}>Back to workspace</button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="board-body">
        <Canvas
          ref={canvas}
          sync={sync}
          comments={comments}
          selection={selection}
          setSelection={select}
          canEdit={edit}
          onComment={openComment}
          onToast={notify}
          voice={voice}
          onVoice={voiceToggle}
          boardName={name}
        />
        {panel && (
          <aside className="right-panel" aria-label={panel + ' panel'}>
            <div className="panel-header">
              <div className="panel-title">
                {panel === 'ai' ? (
                  <span className="panel-icon ai">
                    <Sparkles size={19} />
                  </span>
                ) : panel === 'comments' ? (
                  <MessageCircle size={21} />
                ) : panel === 'history' ? (
                  <History size={21} />
                ) : (
                  <Bell size={21} />
                )}
                <h2>
                  {panel === 'ai'
                    ? 'Mirro AI'
                    : panel === 'comments'
                      ? 'Comments'
                      : panel === 'history'
                        ? 'Version history'
                        : 'Notifications'}
                </h2>
              </div>
              <IconBtn icon={PanelRightClose} label="Close panel" onClick={() => setPanel('')} />
            </div>
            {panel === 'ai' && (
              <div className="panel-content ai-panel">
                <p className="panel-intro">
                  Turn ideas into insights and editable diagrams, together.
                </p>
                {!edit && (
                  <p className="info-box">AI actions require editor or owner permissions.</p>
                )}
                <section className="ai-card">
                  <div className="ai-card-heading">
                    <span className="ai-feature-icon pink">
                      <StickyNote size={21} />
                    </span>
                    <div>
                      <h3>Cluster sticky notes</h3>
                      <p>Group related ideas into labelled themes.</p>
                    </div>
                  </div>
                  <div className="ai-card-caption">
                    {selection.filter((id) =>
                      sync.objects.some((o) => o.id === id && o.type === 'sticky'),
                    ).length || sync.objects.filter((o) => o.type === 'sticky').length}{' '}
                    sticky notes available
                  </div>
                  <Btn
                    icon={Sparkles}
                    onClick={() => task('cluster')}
                    disabled={!edit || !sync.objects.some((o) => o.type === 'sticky')}
                    variant="soft"
                  >
                    Cluster notes
                  </Btn>
                </section>
                <section className="ai-card">
                  <div className="ai-card-heading">
                    <span className="ai-feature-icon blue">
                      <Workflow size={21} />
                    </span>
                    <div>
                      <h3>Text to diagram</h3>
                      <p>Generate editable shapes and connectors.</p>
                    </div>
                  </div>
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Draw the architecture of a URL shortener…"
                    rows={4}
                    aria-label="Describe your diagram"
                  />
                  <Btn
                    icon={Workflow}
                    onClick={() => task('diagram')}
                    disabled={!edit || !prompt.trim()}
                    variant="primary"
                  >
                    Generate diagram
                  </Btn>
                </section>
                <section className="ai-card">
                  <div className="ai-card-heading">
                    <span className="ai-feature-icon green">
                      <FileText size={21} />
                    </span>
                    <div>
                      <h3>Summarize board</h3>
                      <p>Find key themes and actionable next steps.</p>
                    </div>
                  </div>
                  <Btn
                    icon={FileText}
                    onClick={() => task('summary')}
                    disabled={!edit}
                    variant="soft"
                  >
                    Create summary
                  </Btn>
                </section>
                <section className="ai-card">
                  <div className="ai-card-heading">
                    <span className="ai-feature-icon purple">
                      <MessageCircle size={21} />
                    </span>
                    <div>
                      <h3>Critique design</h3>
                      <p>Leave constructive comments on your elements.</p>
                    </div>
                  </div>
                  <Btn
                    icon={MessageCircle}
                    onClick={() => task('critique')}
                    disabled={!edit || !sync.objects.length}
                    variant="soft"
                  >
                    Review design
                  </Btn>
                </section>
                {jobs.length > 0 && (
                  <section className="activity-section">
                    <h3>AI activity</h3>
                    {jobs.slice(0, 6).map((j) => (
                      <div className="job-row" key={j.id}>
                        <div>
                          {j.state === 'done' ? (
                            <CheckCircle2 size={18} className="green-text" />
                          ) : j.state === 'failed' ? (
                            <TriangleAlert size={18} />
                          ) : (
                            <LoaderCircle size={18} className="spin" />
                          )}
                          <span>
                            {
                              {
                                cluster: 'Clustering notes',
                                diagram: 'Text to diagram',
                                summary: 'Board summary',
                                critique: 'Design critique',
                              }[j.kind]
                            }
                          </span>
                          <small>{j.state}</small>
                        </div>
                        {['queued', 'running'].includes(j.state) && (
                          <div className="progress-track">
                            <i style={{ width: Math.max(6, j.progress || 0) + '%' }} />
                          </div>
                        )}
                        {j.error && <small className="error">{j.error}</small>}
                        {j.state === 'done' && j.result?.created_ids?.length > 0 && (
                          <button
                            className="text-button"
                            onClick={() => canvas.current?.focus(j.result.created_ids)}
                          >
                            Show on canvas
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}
            {panel === 'comments' && (
              <div className="panel-content comments-panel">
                <div className="panel-intro">
                  {object
                    ? 'Comments on selected object'
                    : 'Select an object to start or view its discussion.'}
                </div>
                {object && (
                  <div className="comment-target">
                    <span style={{ background: object.color }} />
                    <div>
                      <b>{object.text?.slice(0, 60) || object.type}</b>
                      <small>{object.type}</small>
                    </div>
                  </div>
                )}
                {!object && comments.length > 0 && (
                  <div className="comment-overview">
                    {comments
                      .filter((c) => !c.parent_id)
                      .map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            openComment(c.object_id);
                            canvas.current?.focus([c.object_id]);
                          }}
                        >
                          <Avatar name={c.author} size={27} />
                          <span>
                            <b>{c.author}</b>
                            <small>{c.text}</small>
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      ))}
                  </div>
                )}
                {object && (
                  <>
                    <div className="thread-list">
                      {threads.length === 0 ? (
                        <div className="panel-empty">
                          <MessageCircle size={28} />
                          <p>No comments yet</p>
                          <small>Start a conversation on this object.</small>
                        </div>
                      ) : (
                        threads.map((c) => (
                          <div className={'thread ' + (c.resolved ? 'resolved' : '')} key={c.id}>
                            <div className="comment-head">
                              <Avatar name={c.author} size={27} />
                              <div>
                                <b>{c.author}</b>
                                <small>{formatDate(c.created)}</small>
                              </div>
                              {commentAllowed && (
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    run('/comments/' + c.id, {
                                      method: 'PATCH',
                                      body: { resolved: !c.resolved },
                                    })
                                      .then(refreshComments)
                                      .catch((e) => notify(e.message))
                                  }
                                >
                                  {c.resolved ? 'Reopen' : 'Resolve'}
                                </button>
                              )}
                            </div>
                            <p>{c.text}</p>
                            {comments
                              .filter((r) => r.parent_id === c.id)
                              .map((r) => (
                                <div className="reply" key={r.id}>
                                  <Avatar name={r.author} size={23} />
                                  <div>
                                    <b>{r.author}</b>
                                    <p>{r.text}</p>
                                  </div>
                                </div>
                              ))}
                            {commentAllowed && !c.resolved && (
                              <button className="text-button" onClick={() => setReply(c.id)}>
                                Reply
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                    {commentAllowed && (
                      <form className="comment-form" onSubmit={postComment}>
                        {reply && (
                          <div className="reply-label">
                            Replying to thread
                            <button type="button" onClick={() => setReply(null)}>
                              <X size={15} />
                            </button>
                          </div>
                        )}
                        <textarea
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="Write a comment… use @name to mention"
                          rows={3}
                        />
                        <div className="comment-form-row">
                          <select
                            aria-label="Mention member"
                            value=""
                            onChange={(e) => setCommentText((t) => t + ' @' + e.target.value + ' ')}
                          >
                            <option value="">@ Mention</option>
                            {members
                              .filter((m) => m.id !== meta.user.id)
                              .map((m) => (
                                <option value={m.name} key={m.id}>
                                  {m.name}
                                </option>
                              ))}
                          </select>
                          <Btn
                            type="submit"
                            icon={Send}
                            variant="primary"
                            disabled={!commentText.trim()}
                          >
                            Send
                          </Btn>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}
            {panel === 'history' && (
              <div className="panel-content">
                <p className="panel-intro">
                  Restore a previous version without losing the current state. A checkpoint is saved
                  before each restore.
                </p>
                {edit && (
                  <div className="checkpoint-form">
                    <input
                      value={historyName}
                      onChange={(e) => setHistoryName(e.target.value)}
                      placeholder="Checkpoint name"
                      aria-label="Checkpoint name"
                    />
                    <Btn variant="primary" icon={Plus} onClick={saveVersion}>
                      Save checkpoint
                    </Btn>
                  </div>
                )}
                <div className="history-list">
                  {versions.map((v, i) => (
                    <div className="version-row" key={v.id}>
                      <span className="version-icon">
                        <Clock size={18} />
                      </span>
                      <div>
                        <b>{v.label}</b>
                        <small>
                          {formatDate(v.created)} · {v.author}
                        </small>
                        {i === 0 && <small className="green-text">Latest checkpoint</small>}
                      </div>
                      {edit && (
                        <button className="text-button" onClick={() => setRestore(v)}>
                          Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {panel === 'notifications' && (
              <div className="panel-content">
                {notifs.length === 0 ? (
                  <div className="panel-empty">
                    <Bell size={30} />
                    <p>You're all caught up</p>
                    <small>Mentions and replies will appear here.</small>
                  </div>
                ) : (
                  notifs.map((n) => (
                    <button
                      className={'notification-row ' + (!n.read ? 'unread' : '')}
                      key={n.id}
                      onClick={async () => {
                        await api('/notifications/' + n.id, { token, method: 'PATCH', body: {} });
                        refreshNotifs();
                        const c = comments.find((c) => c.id === n.comment_id);
                        if (n.board_id !== boardId) go('/board/' + n.board_id);
                        else if (c) {
                          openComment(c.object_id);
                          canvas.current?.focus([c.object_id]);
                        }
                      }}
                    >
                      <span className="version-icon">
                        <AtSign size={18} />
                      </span>
                      <span>
                        <b>{n.message}</b>
                        <small>{formatDate(n.created)}</small>
                      </span>
                      {!n.read && <i />}
                    </button>
                  ))
                )}
              </div>
            )}
          </aside>
        )}
      </div>
      {share && (
        <Modal
          title="Share this board"
          onClose={() => {
            setShare(false);
            setShareLink('');
          }}
        >
          <p className="muted">Invite collaborators with a role-based link.</p>
          <div className="share-members">
            <h3>People with access</h3>
            {members.map((m) => (
              <div key={m.id} className="share-user">
                <Avatar name={m.name} />
                <div>
                  <b>{m.name}</b>
                  <small>{m.email || 'Guest collaborator'}</small>
                </div>
                {sync.role === 'owner' && m.role !== 'owner' ? (
                  <select
                    value={m.role}
                    onChange={async (e) => {
                      const role = e.target.value;
                      try {
                        await run('/members/' + m.id, { method: 'PATCH', body: { role } });
                        setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, role } : x)));
                        notify('Permission updated');
                      } catch (err) {
                        notify(err.message);
                      }
                    }}
                  >
                    {['editor', 'commenter', 'viewer'].map((r) => (
                      <option key={r} value={r}>
                        {roles[r]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="role-pill">{roles[m.role]}</span>
                )}
              </div>
            ))}
          </div>
          {sync.role === 'owner' ? (
            <div className="share-link-section">
              <label>
                Link access
                <select
                  value={shareRole}
                  onChange={(e) => {
                    setShareRole(e.target.value);
                    setShareLink('');
                  }}
                >
                  <option value="editor">Can edit</option>
                  <option value="commenter">Can comment</option>
                  <option value="viewer">Can view</option>
                </select>
              </label>
              <Btn icon={Copy} variant="primary" disabled={busy} onClick={makeShare}>
                {busy ? 'Creating…' : 'Create & copy link'}
              </Btn>
              {shareLink && (
                <input
                  className="share-link-input"
                  value={shareLink}
                  readOnly
                  onFocus={(e) => e.target.select()}
                  aria-label="Share link"
                />
              )}
            </div>
          ) : (
            <p className="info-box">Only the board owner can create or change access links.</p>
          )}
        </Modal>
      )}
      {restore && (
        <Modal title="Restore this version?" onClose={() => setRestore(null)}>
          <p>
            Restore <b>{restore.label}</b> from {formatDate(restore.created)}. The current state
            will be preserved as a checkpoint.
          </p>
          <div className="modal-actions">
            <Btn onClick={() => setRestore(null)}>Cancel</Btn>
            <Btn variant="primary" onClick={restoreVersion}>
              Restore version
            </Btn>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          <span>{toast}</span>
          <button onClick={() => setToast('')} aria-label="Dismiss notification">
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
function App() {
  const [session, setSession] = useState(getSession),
    [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const p = () => setPath(location.pathname);
    window.addEventListener('popstate', p);
    return () => window.removeEventListener('popstate', p);
  }, []);
  const onSession = (s) => {
    const clean = { token: s.token, user: s.user };
    saveSession(clean);
    setSession(clean);
  };
  const logout = () => {
    localStorage.removeItem('mirro-session');
    setSession(null);
    go('/');
  };
  const board = path.match(/^\/(?:board|boards)\/([^/]+)\/?$/);
  if (board) return <BoardLoader boardId={board[1]} session={session} onSession={onSession} />;
  const join = path.match(/^\/join\/([^/]+)$/);
  if (join) return <Join code={join[1]} session={session} onSession={onSession} />;
  return session ? (
    <Dashboard session={session} onLogout={logout} />
  ) : (
    <Welcome onSession={onSession} />
  );
}
createRoot(document.getElementById('root')).render(<App />);
