import { 
  signInWithPopup, 
  GithubAuthProvider, 
  signOut as firebaseSignOut, 
  onAuthStateChanged, 
  User 
} from 'firebase/auth';
import { auth } from './config';

export interface AuthState {
  user: User | null;
  githubAccessToken: string | null;
}

const GITHUB_TOKEN_STORAGE_KEY = 'SPATIAL_NOTEBOOK_GITHUB_TOKEN';

export function getStoredGitHubToken(): string | null {
  try {
    return localStorage.getItem(GITHUB_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeGitHubToken(token: string): void {
  try {
    localStorage.setItem(GITHUB_TOKEN_STORAGE_KEY, token);
  } catch {}
}

export function clearGitHubToken(): void {
  try {
    localStorage.removeItem(GITHUB_TOKEN_STORAGE_KEY);
  } catch {}
}

export async function signInWithGitHub(): Promise<{ user: User; token: string | null }> {
  const provider = new GithubAuthProvider();
  provider.addScope('repo');

  const result = await signInWithPopup(auth, provider);
  const credential = GithubAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;

  if (token) {
    storeGitHubToken(token);
  }

  return { user: result.user, token };
}

export async function signOutUser(): Promise<void> {
  clearGitHubToken();
  await firebaseSignOut(auth);
}

export function subscribeToAuthChanges(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}
