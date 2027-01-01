import { expect, test } from 'bun:test';
import {
  hanziInitial,
  hanziPinyin,
  initialLetter,
  pinyinSortKey,
} from '../../server/domain/pinyin.mjs';

test('pinyin resolves exact initials for simplified, traditional, boundary and Latin names', () => {
  expect(hanziInitial('')).toBe('');
  expect(hanziInitial('A')).toBe('');
  expect(hanziPinyin('')).toBe('');
  expect(hanziPinyin('A')).toBe('');

  const cases = [
    ['林晚', 'L', 'lin wan'],
    ['陈美玲', 'C', 'chen mei ling'],
    ['陳美玲', 'C', 'chen mei ling'],
    ['张若曦', 'Z', 'zhang ruo xi'],
    ['張若曦', 'Z', 'zhang ruo xi'],
    ['王小美', 'W', 'wang xiao mei'],
    ['欧阳娜娜', 'O', 'ou yang na na'],
    ['歐陽娜娜', 'O', 'ou yang na na'],
    ['安妮', 'A', 'an ni'],
    ['七月', 'Q', 'qi yue'],
    ['他', 'T', 'ta'],
    ['西施', 'X', 'xi shi'],
    ['丫头', 'Y', 'ya tou'],
    ['哈尼', 'H', 'ha ni'],
    ['白鹿', 'B', 'bai lu'],
  ];

  for (const [text, expectedInitial, expectedPrimary] of cases) {
    expect(initialLetter(text)).toBe(expectedInitial);
    expect(pinyinSortKey(text).split('\u0000')[0]).toBe(expectedPrimary);
  }

  // Repeated lookup hits syllable cache cleanly
  expect(hanziPinyin('林')).toBe('lin');
  expect(hanziPinyin('林')).toBe('lin');

  // Latin, accented Latin, digits and empty inputs
  expect(initialLetter('Clara Lin')).toBe('C');
  expect(initialLetter('Élodie')).toBe('E');
  expect(initialLetter('2025 Lookbook')).toBe('');
  expect(initialLetter('   ')).toBe('');
  expect(pinyinSortKey('')).toBe('');
  expect(pinyinSortKey('Élodie 01').split('\u0000')[0]).toBe('elodie 01');
  expect(pinyinSortKey('林晚Studio').split('\u0000')[0]).toBe('lin wan studio');
});

test('pinyinSortKey interleaves English and Chinese names in true A-Z Pinyin order', () => {
  const mixed = [
    '张若曦',
    'Luna',
    '林晚',
    'Clara Lin',
    '陈美玲',
    '白鹿',
    'Alice',
    '安妮',
    'Zara Bell',
    '王小美',
  ];
  const sorted = [...mixed].sort((a, b) =>
    pinyinSortKey(a).localeCompare(pinyinSortKey(b)),
  );
  expect(sorted).toEqual([
    'Alice',
    '安妮',
    '白鹿',
    '陈美玲',
    'Clara Lin',
    '林晚',
    'Luna',
    '王小美',
    'Zara Bell',
    '张若曦',
  ]);
});
