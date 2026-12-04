// Never derive OAuth redirect URIs from client-controlled request headers.
export function getGoogleCallbackUrl() {
  const configured = process.env.GOOGLE_REDIRECT_URI;
  if (!configured && process.env.NODE_ENV !== 'production') {
    return 'http://localhost:3000/api/auth/google/callback';
  }
  const url = new URL(configured);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/api/auth/google/callback' ||
    url.search ||
    url.hash
  ) {
    throw new Error('GOOGLE_REDIRECT_URI must be an HTTPS Google callback URL');
  }
  return url.href;
}
