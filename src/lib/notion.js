// 반죽 읽기: 굽기 전에 scripts/fetch-notion.mjs가 노션에서 가져온 data/notion.json을 써요.
// 그 파일이 없으면(내 컴퓨터에서 연습할 때) 예전에 받아둔 스냅샷을, 그것도 없으면 빈 사이트를 구워요.
import { readFileSync, existsSync } from 'node:fs';
import { marked } from 'marked';
const file = existsSync('data/notion.json') ? 'data/notion.json' : 'data/notion-snapshot.json';
const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

// 미리보기 모드: 발행 안 된 초안도 보여주고 "초안" 표시를 달아요.
// GitHub Actions(CI)에서는 기본으로 꺼져요. 진짜 사이트에 초안이 나갈 일이 없게.
export const PREVIEW = process.env.PREVIEW === '1' || (!process.env.CI && process.env.PREVIEW !== '0');
const visible = p => PREVIEW || p.발행;

// 본문 → HTML, 그리고 소제목(제목 2)으로 목차 만들기
function render(md) {
  const toc = [];
  let html = marked.parse(md);
  html = html.replace(/<h2>(.*?)<\/h2>/g, (_, text) => {
    const id = `s${toc.length + 1}`;
    toc.push({ id, text: text.replace(/<[^>]+>/g, '') });
    return `<h2 id="${id}">${text}</h2>`;
  });
  return { html, toc };
}

export const notes = (raw.notes ?? []).filter(visible)
  .sort((a, b) => b.작성일.localeCompare(a.작성일))
  .map(p => ({ ...p, ...render(p.본문) }));

export const lab = (raw.lab ?? []).filter(visible)
  .sort((a, b) => b.시작일.localeCompare(a.시작일))
  .map(p => ({ ...p, ...render(p.본문) }));

// 그거 뭐라더라 (용어집): 노션 표와 같은 순서. 작성일 최근 것부터, 같은 날이면 나중에 만든 것부터.
// 새 용어를 넣으면 알아서 맨 앞에 와요. 예전 용어는 건드릴 필요 없어요.
// (만든 시각까지 같으면 노션이 준 순서를 그대로 둬요)
export const words = (raw.words ?? []).filter(visible)
  .sort((a, b) => b.작성일.localeCompare(a.작성일) || (b['만든 시각'] ?? '').localeCompare(a['만든 시각'] ?? ''))
  .map(p => ({ ...p, ...render(p.본문) }));

// 서로 연결: 실험 → 배운 것, 배운 것 → 실험 (반대 방향은 굽기가 계산)
export const notesOf = exp => notes.filter(n => exp['배운 것'].includes(n.id));
export const labsOf = note => lab.filter(x => x['배운 것'].includes(note.id));

export function neighbors(list, slug) {
  const i = list.findIndex(p => p.주소 === slug);
  return { newer: list[i - 1] ?? null, older: list[i + 1] ?? null };
}

export const fmt = d => d.replaceAll('-', '.');
export const statusKey = s => ({ '실험 중': 'run', '완료': 'done', '잠시 멈춤': 'pause' }[s] ?? 'run');

// 찡냥이 기분: 굽는 순간, 마지막으로 글을 쓴 날로부터 며칠 지났는지로 정해요.
const allDates = [...notes.map(n => n.작성일), ...lab.map(x => x.시작일), ...words.map(w => w.작성일)].sort();
const last = allDates.at(-1);
const BAKED_AT = new Date();
const daysSince = last ? Math.floor((BAKED_AT - new Date(last + 'T00:00:00+09:00')) / 864e5) : 99;
export const pet = daysSince <= 1 ? { mood: 'happy', say: ['새 노트 맛있었다냥!', '오늘도 굽는 중이냥', '쓰다듬어 줘서 고맙다냥'] }
  : daysSince <= 5 ? { mood: 'normal', say: ['슬슬 배가 고파진다냥', '다음 노트는 뭐냥?', '옆자리 지키는 중이냥'] }
  : { mood: 'hungry', say: [`${daysSince}일째 노트를 못 먹었다냥…`, '밥그릇이 비었다냥…', '노트 한 편이면 된다냥…'] };
export const petDays = daysSince;
