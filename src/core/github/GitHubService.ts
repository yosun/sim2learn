import { CanonicalWorldDocument } from '../document/schema';

export interface GitHubPushOptions {
  token: string;
  owner: string;
  repo: string;
  path: string;
  branch?: string;
  document: CanonicalWorldDocument;
  commitMessage?: string;
}

export interface GitHubPullOptions {
  token: string;
  owner: string;
  repo: string;
  path: string;
  branch?: string;
}

function toBase64(str: string): string {
  return btoa(unescape(encodeURIComponent(str)));
}

function fromBase64(str: string): string {
  return decodeURIComponent(escape(atob(str)));
}

export function generateReadmeContent(worldName: string, worldDescription?: string, slug?: string): string {
  const targetSlug = slug || encodeURIComponent(worldName.toLowerCase().replace(/\s+/g, '-'));
  const learnMagicalUrl = `https://learnmagical.com/world?slug=${targetSlug}`;

  return `# 🌌 ${worldName}

${worldDescription || 'An interactive 3D Spatial Notebook simulation.'}

---

### 🚀 Interactive 3D Preview & Execution
Experience and run this simulation live on **LearnMagical**:

👉 **[Launch Simulation on LearnMagical.com](${learnMagicalUrl})**

---
*Powered by [LearnMagical](https://learnmagical.com) — The AI-Native Educational Spatial Notebook Platform.*
`;
}

export async function fetchFileSha(
  token: string,
  owner: string,
  repo: string,
  path: string,
  branch = 'main'
): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });

    if (res.ok) {
      const data = await res.json();
      return data.sha || null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function pushWorldToGitHub(options: GitHubPushOptions): Promise<{ success: boolean; url?: string; error?: string }> {
  const { token, owner, repo, path, branch = 'main', document, commitMessage } = options;

  try {
    const jsonStr = JSON.stringify(document, null, 2);
    const contentBase64 = toBase64(jsonStr);

    const existingSha = await fetchFileSha(token, owner, repo, path, branch);

    const body: any = {
      message: commitMessage || `Update ${document.name || 'world'} simulation via LearnMagical Spatial Notebook`,
      content: contentBase64,
      branch,
    };

    if (existingSha) {
      body.sha = existingSha;
    }

    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.github.v3+json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = await res.json();
      return { success: false, error: errData.message || 'Failed to commit file to GitHub.' };
    }

    const data = await res.json();

    // Optionally create/update README.md to feature the LearnMagical link
    const readmeSha = await fetchFileSha(token, owner, repo, 'README.md', branch);
    const readmeContent = generateReadmeContent(document.name || 'Spatial Simulation', (document as any).description, document.id);
    const readmeBody: any = {
      message: `Update README with LearnMagical preview link for ${document.name || 'simulation'}`,
      content: toBase64(readmeContent),
      branch,
    };
    if (readmeSha) readmeBody.sha = readmeSha;

    await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/README.md`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.github.v3+json',
      },
      body: JSON.stringify(readmeBody),
    }).catch(() => {}); // non-blocking error for README

    return { success: true, url: data.content?.html_url };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error pushing to GitHub.' };
  }
}

export async function pullWorldFromGitHub(options: GitHubPullOptions): Promise<{ success: boolean; document?: CanonicalWorldDocument; error?: string }> {
  const { token, owner, repo, path, branch = 'main' } = options;

  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });

    if (!res.ok) {
      const errData = await res.json();
      return { success: false, error: errData.message || 'File not found on GitHub.' };
    }

    const data = await res.json();
    if (!data.content) {
      return { success: false, error: 'Empty file content received from GitHub.' };
    }

    const jsonStr = fromBase64(data.content.replace(/\n/g, ''));
    const doc = JSON.parse(jsonStr) as CanonicalWorldDocument;

    return { success: true, document: doc };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to parse world document from GitHub.' };
  }
}
