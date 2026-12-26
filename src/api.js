export async function api(path, { token, method = 'GET', body, signal } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = { error: 'Server unavailable' };
  }
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}
export const getSession = () => {
  try {
    return JSON.parse(localStorage.getItem('mirro-session') || 'null');
  } catch {
    return null;
  }
};
export const saveSession = (s) => localStorage.setItem('mirro-session', JSON.stringify(s));
export const go = (path) => {
  history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
