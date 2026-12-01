const BASE_URL = '/api';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(method, path, body) {
  const options = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, options);
  } catch {
    throw new ApiError('Сервер недоступен — проверьте подключение и что сервер запущен', 0);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(payload?.error ?? `Ошибка сервера (${response.status})`, response.status);
  return payload;
}

const id = (value) => encodeURIComponent(value);

export const fetchBoard = () => request('GET', '/board');
export const replaceBoard = (data) => request('PUT', '/board', { data });
export const resetBoard = () => request('POST', '/board/reset');

export const postTask = (fields) => request('POST', '/tasks', fields);
export const patchTask = (taskId, fields) => request('PATCH', `/tasks/${id(taskId)}`, fields);

export const postComment = (taskId, text) => request('POST', `/tasks/${id(taskId)}/comments`, { text });

export const postTag = (name) => request('POST', '/tags', { name });

export const postMember = ({ name, email }) => request('POST', '/members', { name, email });
export const patchMember = (memberId, fields) => request('PATCH', `/members/${id(memberId)}`, fields);
export const deleteMember = (memberId) => request('DELETE', `/members/${id(memberId)}`);
