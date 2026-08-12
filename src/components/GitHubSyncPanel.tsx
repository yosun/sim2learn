import { useState } from 'react';
import { GitBranch, Upload, Download, Loader2, ExternalLink, Code } from 'lucide-react';
import { signInWithGitHub, signOutUser, getStoredGitHubToken } from '../core/firebase/authService';
import { pushWorldToGitHub, pullWorldFromGitHub } from '../core/github/GitHubService';
import { WorldRuntime, replaceWorld } from '../core/runtime/WorldRuntime';

interface GitHubSyncPanelProps {
  runtime: WorldRuntime;
  onWorldReplace?: (newRuntime: WorldRuntime) => void;
  onClose?: () => void;
}

export function GitHubSyncPanel({ runtime, onWorldReplace, onClose }: GitHubSyncPanelProps) {
  const [token, setToken] = useState<string | null>(getStoredGitHubToken());
  const [repo, setRepo] = useState<string>(() => localStorage.getItem('GITHUB_SYNC_REPO') || '');
  const [filePath, setFilePath] = useState<string>(() => localStorage.getItem('GITHUB_SYNC_PATH') || 'world.json');
  const [branch, setBranch] = useState<string>(() => localStorage.getItem('GITHUB_SYNC_BRANCH') || 'main');
  
  const [loading, setLoading] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string; link?: string } | null>(null);

  const handleGitHubLogin = async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await signInWithGitHub();
      if (res.token) {
        setToken(res.token);
        setStatusMessage({ type: 'success', text: `Authenticated as ${res.user.displayName || res.user.email || 'GitHub User'}` });
      } else {
        setStatusMessage({ type: 'error', text: 'Failed to retrieve GitHub access token from login.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'GitHub Auth failed.' });
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOutUser();
    setToken(null);
    setStatusMessage({ type: 'info', text: 'Disconnected from GitHub.' });
  };

  const handleSaveConfig = () => {
    localStorage.setItem('GITHUB_SYNC_REPO', repo);
    localStorage.setItem('GITHUB_SYNC_PATH', filePath);
    localStorage.setItem('GITHUB_SYNC_BRANCH', branch);
  };

  const handlePush = async () => {
    if (!token) {
      setStatusMessage({ type: 'error', text: 'Please connect your GitHub account first.' });
      return;
    }
    const [owner, repoName] = repo.split('/');
    if (!owner || !repoName) {
      setStatusMessage({ type: 'error', text: 'Please enter repository in "owner/repo" format (e.g. username/my-simulations).' });
      return;
    }

    handleSaveConfig();
    setLoading(true);
    setStatusMessage({ type: 'info', text: 'Pushing simulation & generating README on GitHub...' });

    const result = await pushWorldToGitHub({
      token,
      owner,
      repo: repoName,
      path: filePath,
      branch,
      document: runtime.document
    });

    setLoading(false);
    if (result.success) {
      setStatusMessage({
        type: 'success',
        text: 'Successfully pushed simulation to GitHub with LearnMagical preview link!',
        link: result.url
      });
    } else {
      setStatusMessage({ type: 'error', text: result.error || 'Push failed.' });
    }
  };

  const handlePull = async () => {
    if (!token) {
      setStatusMessage({ type: 'error', text: 'Please connect your GitHub account first.' });
      return;
    }
    const [owner, repoName] = repo.split('/');
    if (!owner || !repoName) {
      setStatusMessage({ type: 'error', text: 'Please enter repository in "owner/repo" format (e.g. username/my-simulations).' });
      return;
    }

    handleSaveConfig();
    setLoading(true);
    setStatusMessage({ type: 'info', text: 'Fetching simulation from GitHub...' });

    const result = await pullWorldFromGitHub({
      token,
      owner,
      repo: repoName,
      path: filePath,
      branch
    });

    setLoading(false);
    if (result.success && result.document) {
      const loadResult = await replaceWorld(result.document);
      if (loadResult.success && loadResult.runtime) {
        if (onWorldReplace) onWorldReplace(loadResult.runtime);
        setStatusMessage({ type: 'success', text: 'Successfully pulled and loaded world from GitHub!' });
      } else {
        setStatusMessage({ type: 'error', text: loadResult.errors?.join(', ') || 'Validation error restoring world.' });
      }
    } else {
      setStatusMessage({ type: 'error', text: result.error || 'Pull failed.' });
    }
  };

  return (
    <div className="panel right-panel" style={{ width: '360px', padding: '16px', background: '#111827', color: '#f3f4f6', borderLeft: '1px solid #374151' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #1f2937', paddingBottom: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold', fontSize: '14px', color: '#60a5fa' }}>
          <GitBranch size={18} /> GitHub Cloud Sync
        </div>
        {onClose && (
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer' }}>✕</button>
        )}
      </div>

      <div style={{ fontSize: '12px', color: '#9ca3af', marginBottom: '16px' }}>
        Optionally sync your interactive 3D simulations directly to a GitHub repository. Includes an automatic **LearnMagical** preview badge in your repository's README!
      </div>

      {!token ? (
        <button
          onClick={handleGitHubLogin}
          disabled={loading}
          style={{
            width: '100%',
            padding: '10px',
            background: '#24292e',
            color: 'white',
            border: '1px solid #444c56',
            borderRadius: '6px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            fontWeight: 'bold',
            fontSize: '13px',
            marginBottom: '16px'
          }}
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Code size={16} />}
          Connect with GitHub OAuth
        </button>
      ) : (
        <div style={{ marginBottom: '16px', background: 'rgba(37, 99, 235, 0.1)', border: '1px solid rgba(37, 99, 235, 0.3)', padding: '10px', borderRadius: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', color: '#93c5fd', fontWeight: 'bold' }}>✓ Connected to GitHub</span>
            <button onClick={handleLogout} style={{ background: 'transparent', border: 'none', color: '#f87171', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline' }}>
              Disconnect
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
        <div>
          <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#d1d5db', marginBottom: '4px' }}>
            Repository (owner/repo)
          </label>
          <input
            type="text"
            placeholder="e.g. username/spatial-worlds"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            style={{ width: '100%', padding: '6px 10px', background: '#1f2937', border: '1px solid #374151', borderRadius: '4px', color: 'white', fontSize: '12px' }}
          />
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <div style={{ flex: 2 }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#d1d5db', marginBottom: '4px' }}>
              File Path
            </label>
            <input
              type="text"
              placeholder="world.json"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', background: '#1f2937', border: '1px solid #374151', borderRadius: '4px', color: 'white', fontSize: '12px' }}
            />
          </div>

          <div style={{ flex: 1 }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: 'bold', color: '#d1d5db', marginBottom: '4px' }}>
              Branch
            </label>
            <input
              type="text"
              placeholder="main"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', background: '#1f2937', border: '1px solid #374151', borderRadius: '4px', color: 'white', fontSize: '12px' }}
            />
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
        <button
          onClick={handlePush}
          disabled={loading || !token}
          style={{
            flex: 1,
            padding: '8px',
            background: token ? '#16a34a' : '#374151',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: token ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontWeight: 'bold',
            fontSize: '12px'
          }}
        >
          <Upload size={14} /> Push World
        </button>

        <button
          onClick={handlePull}
          disabled={loading || !token}
          style={{
            flex: 1,
            padding: '8px',
            background: token ? '#2563eb' : '#374151',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: token ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontWeight: 'bold',
            fontSize: '12px'
          }}
        >
          <Download size={14} /> Pull World
        </button>
      </div>

      {statusMessage && (
        <div style={{
          padding: '10px',
          borderRadius: '6px',
          fontSize: '12px',
          background: statusMessage.type === 'error' ? 'rgba(239, 68, 68, 0.15)' : statusMessage.type === 'success' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(59, 130, 246, 0.15)',
          border: `1px solid ${statusMessage.type === 'error' ? 'rgba(239, 68, 68, 0.4)' : statusMessage.type === 'success' ? 'rgba(34, 197, 94, 0.4)' : 'rgba(59, 130, 246, 0.4)'}`,
          color: statusMessage.type === 'error' ? '#fca5a5' : statusMessage.type === 'success' ? '#86efac' : '#93c5fd'
        }}>
          {statusMessage.text}
          {statusMessage.link && (
            <a href={statusMessage.link} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#60a5fa', marginTop: '6px', marginLeft: '4px', textDecoration: 'underline' }}>
              View on GitHub <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
