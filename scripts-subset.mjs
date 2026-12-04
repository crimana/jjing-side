// 구운 뒤에 한 번 더: 사이트에 실제로 쓰인 글자만 남긴 글꼴 만들기
// 536KB 전체 글꼴 → 이 사이트에서 쓰는 글자만 담은 작은 글꼴
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { globSync } from 'node:fs';
import subsetFont from 'subset-font';

const pages = globSync('dist/**/*.html');
let text = '';
for (const f of pages) {
  const html = await readFile(f, 'utf8');
  text += html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
  // 찡냥이 말풍선 대사처럼 스크립트 안에 있는 글자도 포함
  for (const m of html.matchAll(/"([^"]*[가-힣][^"]*)"/g)) text += m[1];
  // tools/ 안의 도구(검사기 등)는 화면 문구가 스크립트 곳곳에 있어서, 한글은 전부 포함
  if (f.includes('/tools/')) text += (html.match(/[가-힣·→↗…]/g) ?? []).join('');
}
for (let c = 0x20; c < 0x7f; c++) text += String.fromCharCode(c);
const used = [...new Set(text)].join('');
const full = await readFile('fonts/SUITE-Variable.woff2');
const small = await subsetFont(full, used, { targetFormat: 'woff2', variationAxes: { wght: { min: 300, max: 900 } } });
await mkdir('dist/fonts', { recursive: true });
await writeFile('dist/fonts/suite.woff2', small);
console.log(`글자 ${[...new Set(text)].length}개 · ${(full.length / 1024).toFixed(0)}KB → ${(small.length / 1024).toFixed(0)}KB`);
