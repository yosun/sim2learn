import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const browserRoot = path.resolve('dist');
const forbiddenMarkers = [
  'GEMINI_API_KEY',
  'VITE_GEMINI_API_KEY',
  'GoogleGenAI',
  '@google/genai'
];
const configuredKey = process.env.GEMINI_API_KEY?.trim();
if (configuredKey) {
  forbiddenMarkers.push(configuredKey);
  if (configuredKey.length >= 24) {
    forbiddenMarkers.push(configuredKey.slice(0, 12), configuredKey.slice(-12));
  }
}

async function browserFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? browserFiles(target) : [target];
  }));
  return files.flat();
}

for (const file of await browserFiles(browserRoot)) {
  const contents = await readFile(file);
  const text = contents.toString('utf8');
  const marker = forbiddenMarkers.find(candidate => text.includes(candidate));
  if (marker) {
    throw new Error(`Browser bundle security check failed in ${path.relative(browserRoot, file)} (${marker.length}-character forbidden marker)`);
  }
}

console.log('Browser bundle security check passed: no Gemini credential or server SDK markers found.');
