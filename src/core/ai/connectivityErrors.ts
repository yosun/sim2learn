/**
 * Helper utility to map raw network errors, API status codes, and connection resets
 * into clear, human-friendly error messages with actionable advice.
 */

export interface FormattedConnectivityError {
  title: string;
  message: string;
  isOffline: boolean;
  actionHint: string;
  technicalDetails?: string;
}

export function formatConnectivityError(err: unknown): FormattedConnectivityError {
  const errStr = String((err as any)?.message || err || '');
  const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (
    isBrowserOffline ||
    errStr.includes('Failed to fetch') ||
    errStr.includes('ERR_INTERNET_DISCONNECTED') ||
    errStr.includes('NetworkError') ||
    errStr.includes('network error')
  ) {
    return {
      title: 'AI Generation Error',
      message: errStr.includes('Network error') ? errStr : 'You appear to be offline or your network connection was interrupted.',
      isOffline: true,
      actionHint: 'Switched to local physics engine fallback. Reconnect to resume live Gemini AI.',
      technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
    };
  }

  if (
    errStr.includes('World generation deadline exceeded') ||
    errStr.includes('backend request timed out') ||
    errStr.includes(' timed out')
  ) {
    return {
      title: 'AI Generation Timed Out',
      message: 'The experiment could not be prepared within the generation time limit. Your current world was left unchanged.',
      isOffline: false,
      actionHint: 'Try a narrower request or retry. The diagnostics trace can identify the stage that exceeded the budget.',
      technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
    };
  }

  if (
    errStr.includes('connection reset') ||
    errStr.includes('ECONNRESET') ||
    errStr.includes('socket hang up') ||
    errStr.includes('streamGenerateContent')
  ) {
    return {
      title: 'AI Generation Error',
      message: 'The connection to Gemini AI was unexpectedly reset by the server or network.',
      isOffline: false,
      actionHint: 'Fell back to local intent parser. Feel free to try your prompt again.',
      technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
    };
  }

  if (errStr.includes('429') || errStr.toLowerCase().includes('quota') || errStr.toLowerCase().includes('rate limit')) {
    return {
      title: 'AI Generation Error',
      message: 'Gemini API received too many requests in a short period (Rate Limited).',
      isOffline: false,
      actionHint: 'Please wait a few seconds before submitting your next prompt.',
      technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
    };
  }

  if (
    errStr.includes('503') ||
    errStr.includes('502') ||
    errStr.includes('504') ||
    errStr.toLowerCase().includes('service unavailable') ||
    errStr.toLowerCase().includes('bad gateway')
  ) {
    return {
      title: 'AI Generation Error',
      message: errStr.includes('500') || errStr.includes('503') ? errStr : 'The Gemini server is experiencing high load or temporary maintenance.',
      isOffline: false,
      actionHint: 'Using offline intent parser until service recovers.',
      technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
    };
  }

  return {
    title: 'AI Generation Error',
    message: errStr !== '[object Object]' ? errStr : 'Could not reach Gemini AI service.',
    isOffline: false,
    actionHint: 'Processed prompt using local physics engine.',
    technicalDetails: errStr !== '[object Object]' ? errStr : undefined,
  };
}
