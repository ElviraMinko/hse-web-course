import { createSeedData } from '../js/data/seed.js';
import { findDataProblem } from '../js/data/schema.js';
import {
  AVATAR_TONES, BASE_TAGS, PRIORITIES, ROLES, STATUSES, TASK_TITLE_MAX, TASK_TITLE_MIN, isKnown,
} from '../js/data/dictionaries.js';
import { validateInvite } from '../js/utils/validation.js';
import { todayISO } from '../js/utils/date.js';
import { getDb, nextNumber, replaceDb, saveDb } from './db.js';

const MAX_BODY_BYTES = 3 * 1024 * 1024;
const DESCRIPTION_MAX = 5000;
const COMMENT_MAX = 2000;
const TAG_MAX = 30;
const TAGS_PER_TASK_MAX = 20;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);
const tidy = (text) => text.trim().replace(/\s+/g, ' ');
const isString = (value) => typeof value === 'string';
const has = (object, key) => Object.hasOwn(object, key);

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readJsonBody(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Тело запроса должно быть в формате JSON');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Слишком большой запрос');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw badRequest('Не удалось разобрать JSON');
  }
}

const publicBoard = ({ sprint, members, tasks, comments, customTags }) => ({ sprint, members, tasks, comments, customTags });
const currentUser = () => getDb().members.find((member) => member.isCurrentUser);
const allTags = () => [...BASE_TAGS, ...getDb().customTags];

function findTask(id) {
  const task = getDb().tasks.find((item) => item.id === id);
  if (!task) throw new HttpError(404, 'Задача не найдена');
  return task;
}

function findMember(id) {
  const member = getDb().members.find((item) => item.id === id);
  if (!member) throw new HttpError(404, 'Участник не найден');
  return member;
}

function readTaskFields(body, current) {
  const fields = {};
  const take = (key) => has(body, key) || !current;

  if (take('title')) {
    if (!isString(body.title)) throw badRequest('Добавьте название задачи');
    const title = body.title.trim();
    if (title.length < TASK_TITLE_MIN || title.length > TASK_TITLE_MAX) {
      throw badRequest(`Название должно быть от ${TASK_TITLE_MIN} до ${TASK_TITLE_MAX} символов`);
    }
    fields.title = title;
  }

  if (take('description')) {
    const description = body.description ?? '';
    if (!isString(description) || description.length > DESCRIPTION_MAX) throw badRequest('Описание записано с ошибкой');
    fields.description = description.trim();
  }

  if (take('status')) {
    const status = body.status ?? 'backlog';
    if (!isKnown(STATUSES, status)) throw badRequest('Неизвестный статус');
    fields.status = status;
  }

  if (take('priority')) {
    const priority = body.priority ?? 'medium';
    if (!isKnown(PRIORITIES, priority)) throw badRequest('Неизвестный приоритет');
    fields.priority = priority;
  }

  if (take('assigneeId')) {
    const assigneeId = body.assigneeId || null;
    if (assigneeId !== null) findMember(assigneeId);
    fields.assigneeId = assigneeId;
  }

  if (take('tags')) {
    const tags = body.tags ?? [];
    if (!Array.isArray(tags) || !tags.every(isString) || tags.length > TAGS_PER_TASK_MAX) throw badRequest('Теги записаны с ошибкой');
    fields.tags = [...new Set(tags.map(tidy).filter(Boolean))];
  }

  if (take('due')) {
    const due = body.due || '';
    if (!isString(due) || (due && !DATE_PATTERN.test(due))) throw badRequest('Дедлайн должен быть датой в формате ГГГГ-ММ-ДД');
    fields.due = due;
  }

  return fields;
}

const handlers = {
  getBoard: () => [200, publicBoard(getDb())],

  async replaceBoard({ body }) {
    const problem = findDataProblem(body.data);
    if (problem) throw badRequest(`Данные повреждены: ${problem}`);
    await replaceDb(body.data);
    return [200, publicBoard(getDb())];
  },

  async resetBoard() {
    await replaceDb(createSeedData());
    return [200, publicBoard(getDb())];
  },

  listTasks: ({ query }) => {
    const status = query.get('status');
    const assignee = query.get('assigneeId');
    const tasks = getDb().tasks
      .filter((task) => !status || task.status === status)
      .filter((task) => !assignee || task.assigneeId === assignee);
    return [200, tasks];
  },

  getTask: ({ params }) => [200, findTask(params[0])],

  async createTask({ body }) {
    const fields = readTaskFields(body, null);
    const number = nextNumber('task');
    const task = {
      id: `t${number}`,
      code: `SPR-${number}`,
      authorId: currentUser().id,
      createdAt: todayISO(),
      ...fields,
    };
    getDb().tasks.push(task);
    await saveDb();
    return [201, task];
  },

  async updateTask({ params, body }) {
    const task = findTask(params[0]);
    Object.assign(task, readTaskFields(body, task));
    await saveDb();
    return [200, task];
  },

  listComments: ({ params }) => {
    const task = findTask(params[0]);
    const comments = getDb().comments
      .filter((comment) => comment.taskId === task.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return [200, comments];
  },

  async addComment({ params, body }) {
    const task = findTask(params[0]);
    const text = isString(body.text) ? body.text.trim() : '';
    if (!text) throw badRequest('Комментарий пустой');
    if (text.length > COMMENT_MAX) throw badRequest(`Комментарий не длиннее ${COMMENT_MAX} символов`);
    const comment = {
      id: `c${nextNumber('comment')}`,
      taskId: task.id,
      authorId: currentUser().id,
      text,
      createdAt: new Date().toISOString(),
    };
    getDb().comments.push(comment);
    await saveDb();
    return [201, comment];
  },

  async addTag({ body }) {
    const name = isString(body.name) ? tidy(body.name) : '';
    if (!name || name.length > TAG_MAX) throw badRequest(`Тег должен быть от 1 до ${TAG_MAX} символов`);
    const existing = allTags().find((tag) => tag.toLowerCase() === name.toLowerCase());
    if (existing) return [200, { name: existing }];
    getDb().customTags.push(name);
    await saveDb();
    return [201, { name }];
  },

  async inviteMember({ body }) {
    if (currentUser().role !== 'admin') throw new HttpError(403, 'Приглашать участников может только администратор');
    const values = { name: isString(body.name) ? body.name : '', email: isString(body.email) ? body.email : '' };
    const errors = validateInvite(values, getDb().members);
    const message = errors.name ?? errors.email;
    if (message) throw new HttpError(errors.email === 'Этот человек уже в команде' ? 409 : 400, message);

    const number = nextNumber('member');
    const member = {
      id: `m${number}`,
      name: tidy(values.name),
      email: values.email.trim().toLowerCase(),
      role: 'member',
      tone: AVATAR_TONES[(number - 1) % AVATAR_TONES.length],
      lastSeenAt: null,
    };
    getDb().members.push(member);
    await saveDb();
    return [201, member];
  },

  async updateMember({ params, body }) {
    const member = findMember(params[0]);
    if (member.isCurrentUser) throw new HttpError(409, 'Нельзя менять собственную роль');
    if (!isKnown(ROLES, body.role)) throw badRequest('Неизвестная роль');
    member.role = body.role;
    await saveDb();
    return [200, member];
  },

  async removeMember({ params }) {
    const member = findMember(params[0]);
    if (member.isCurrentUser) throw new HttpError(409, 'Нельзя удалить себя из команды');
    const db = getDb();
    db.members = db.members.filter((item) => item.id !== member.id);
    const freed = db.tasks.filter((task) => task.assigneeId === member.id);
    for (const task of freed) task.assigneeId = null;
    await saveDb();
    return [200, { id: member.id, unassignedTaskIds: freed.map((task) => task.id) }];
  },
};

const ID = '([\\w-]+)';
const routes = [
  ['GET', '/board', 'getBoard'],
  ['PUT', '/board', 'replaceBoard'],
  ['POST', '/board/reset', 'resetBoard'],
  ['GET', '/tasks', 'listTasks'],
  ['POST', '/tasks', 'createTask'],
  ['GET', `/tasks/${ID}`, 'getTask'],
  ['PATCH', `/tasks/${ID}`, 'updateTask'],
  ['GET', `/tasks/${ID}/comments`, 'listComments'],
  ['POST', `/tasks/${ID}/comments`, 'addComment'],
  ['POST', '/tags', 'addTag'],
  ['POST', '/members', 'inviteMember'],
  ['PATCH', `/members/${ID}`, 'updateMember'],
  ['DELETE', `/members/${ID}`, 'removeMember'],
].map(([method, path, handler]) => ({ method, pattern: new RegExp(`^/api${path}$`), handler }));

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export const isApiPath = (path) => path === '/api' || path.startsWith('/api/');

export async function handleApi(request, response, url) {
  const matching = routes
    .map((route) => ({ route, match: route.pattern.exec(url.pathname) }))
    .filter(({ match }) => match);

  if (!matching.length) {
    sendJson(response, 404, { error: 'Такого адреса в API нет' });
    return;
  }

  const found = matching.find(({ route }) => route.method === request.method);
  if (!found) {
    response.setHeader('Allow', matching.map(({ route }) => route.method).join(', '));
    sendJson(response, 405, { error: 'Метод не поддерживается' });
    return;
  }

  try {
    const sendsBody = Number(request.headers['content-length'] ?? 0) > 0 || Boolean(request.headers['transfer-encoding']);
    const hasBody = BODY_METHODS.has(request.method) && sendsBody;
    const body = hasBody ? await readJsonBody(request) : {};
    const [status, payload] = await handlers[found.route.handler]({
      params: found.match.slice(1),
      query: url.searchParams,
      body,
    });
    sendJson(response, status, payload);
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error(error);
    sendJson(response, 500, { error: 'Внутренняя ошибка сервера' });
  }
}
