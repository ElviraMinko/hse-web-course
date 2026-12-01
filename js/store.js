import * as api from './api.js';
import { BASE_TAGS } from './data/dictionaries.js';

const PREFERENCES_KEY = 'sprint-tracker:preferences';
const DEFAULT_PREFERENCES = { boardFilter: 'all', boardTab: 'progress', teamFilter: 'all' };

let storageProblem = null;
let problemListener = null;
let state = null;
let preferences = loadPreferences();

function reportProblem(problem) {
  storageProblem = problem;
  problemListener?.(problem);
}

function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    return { ...DEFAULT_PREFERENCES, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch (error) {
    if (!(error instanceof SyntaxError)) reportProblem('unavailable');
    return { ...DEFAULT_PREFERENCES };
  }
}

function savePreferences() {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    reportProblem('save-failed');
  }
}

export function watchStorageProblems(listener) {
  problemListener = listener;
  if (storageProblem) listener(storageProblem);
}

export async function loadStore() {
  state = await api.fetchBoard();
}

export const getSprint = () => state.sprint;
export const getTasks = () => state.tasks;
export const getTask = (id) => state.tasks.find((task) => task.id === id) ?? null;
export const getMembers = () => state.members;
export const getMember = (id) => state.members.find((member) => member.id === id) ?? null;
export const getCurrentUser = () => state.members.find((member) => member.isCurrentUser);
export const isCurrentUserAdmin = () => getCurrentUser().role === 'admin';
export const getTags = () => [...BASE_TAGS, ...state.customTags];
export const getPreference = (key) => preferences[key];
export const getSnapshot = () => structuredClone({ ...state, preferences });

export function getComments(taskId) {
  return state.comments
    .filter((comment) => comment.taskId === taskId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function countActiveTasks(memberId) {
  return state.tasks.filter((task) => task.assigneeId === memberId && task.status !== 'done').length;
}

function applyTask(saved) {
  const task = getTask(saved.id);
  if (task) return Object.assign(task, saved);
  state.tasks.push(saved);
  return saved;
}

export async function createTask(fields) {
  return applyTask(await api.postTask(fields));
}

export async function updateTask(id, fields) {
  return applyTask(await api.patchTask(id, fields));
}

export async function setTaskStatus(id, status) {
  const task = getTask(id);
  if (!task || task.status === status) return false;
  applyTask(await api.patchTask(id, { status }));
  return true;
}

export async function addComment(taskId, text) {
  const comment = await api.postComment(taskId, text);
  state.comments.push(comment);
  return comment;
}

export async function addTag(name) {
  const { name: tag } = await api.postTag(name);
  if (!getTags().includes(tag)) state.customTags.push(tag);
  return tag;
}

export async function inviteMember(fields) {
  const member = await api.postMember(fields);
  state.members.push(member);
  return member;
}

export async function setMemberRole(id, role) {
  const member = getMember(id);
  if (!member || member.isCurrentUser || member.role === role) return false;
  Object.assign(member, await api.patchMember(id, { role }));
  return true;
}

export async function removeMember(id) {
  const { unassignedTaskIds } = await api.deleteMember(id);
  state.members = state.members.filter((member) => member.id !== id);
  for (const task of state.tasks) {
    if (unassignedTaskIds.includes(task.id)) task.assigneeId = null;
  }
  return unassignedTaskIds.length;
}

export function setPreference(key, value) {
  preferences[key] = value;
  savePreferences();
}

export async function resetData() {
  state = await api.resetBoard();
  preferences = { ...DEFAULT_PREFERENCES, reminders: preferences.reminders };
  savePreferences();
}

export async function replaceAllData(data) {
  const { preferences: imported, ...board } = data;
  state = await api.replaceBoard(board);
  preferences = { ...DEFAULT_PREFERENCES, ...imported };
  savePreferences();
}
