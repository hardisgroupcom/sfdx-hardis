// Arrays and nested objects.
import { SfError } from '@salesforce/core';
import { t } from './i18n.js';

export function arrayUniqueByKey(array, key: string) {
  const keys = new Set();
  return array.filter((el) => !keys.has(el[key]) && keys.add(el[key]));
}

export function arrayUniqueByKeys(array, keysIn: string[]) {
  const keys = new Set();
  const buildKey = (el) => {
    return keysIn.map((key) => el[key]).join(';');
  };
  return array.filter((el) => !keys.has(buildKey(el)) && keys.add(buildKey(el)));
}

export function getNested(nestedObj, pathArr) {
  return pathArr.reduce((obj, key) => (obj && obj[key] !== 'undefined' ? obj[key] : undefined), nestedObj);
}

export function sortCrossPlatform(arr: any[]) {
  return arr.sort((a, b) => {
    // Normalize to string in case elements are not strings
    const strA = String(a).normalize('NFD');
    const strB = String(b).normalize('NFD');

    // 1. Base comparison: case-insensitive, accent-insensitive
    const baseCompare = strA.localeCompare(strB, 'en', { sensitivity: 'base' });
    if (baseCompare !== 0) return baseCompare;

    // 2. Tie-breaker: uppercase before lowercase
    const isAUpper = strA[0] === strA[0].toUpperCase();
    const isBUpper = strB[0] === strB[0].toUpperCase();

    if (isAUpper && !isBUpper) return -1;
    if (!isAUpper && isBUpper) return 1;

    return 0;
  });
}

export function chunkArray<T>(input: T[], size: number): T[][] {
  if (size < 1) {
    throw new SfError(t('crudChunkSizeMustBePositive', { value: String(size) }));
  }
  const chunks: T[][] = [];
  for (let i = 0; i < input.length; i += size) {
    chunks.push(input.slice(i, i + size));
  }
  return chunks;
}
