import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createSeedData } from '../js/data/seed.js';
import { findDataProblem, normalizeData } from '../js/data/schema.js';

const DB_PATH = process.env.DB_PATH || join(import.meta.dirname, '..', 'storage', 'db.json');

let data = null;
let writing = Promise.resolve();

function prepare(raw) {
  const { preferences, ...rest } = normalizeData(raw);
  return rest;
}

export async function loadDb() {
  try {
    const saved = JSON.parse(await readFile(DB_PATH, 'utf8'));
    const problem = findDataProblem(saved);
    if (!problem) {
      data = prepare(saved);
      return;
    }
    console.warn(`Файл данных повреждён (${problem}) — загружены демонстрационные данные`);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Не удалось прочитать файл данных — загружены демонстрационные данные');
  }
  await replaceDb(createSeedData());
}

export const getDb = () => data;

export function saveDb() {
  const snapshot = JSON.stringify(data, null, 2);
  writing = writing.catch(() => {}).then(async () => {
    await mkdir(dirname(DB_PATH), { recursive: true });
    const temporary = `${DB_PATH}.tmp`;
    await writeFile(temporary, snapshot);
    await rename(temporary, DB_PATH);
  });
  return writing;
}

export function replaceDb(raw) {
  data = prepare(raw);
  return saveDb();
}

export function nextNumber(kind) {
  return data.counters[kind]++;
}
