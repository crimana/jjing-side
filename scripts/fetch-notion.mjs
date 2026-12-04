// 노션에서 반죽 가져오기 (굽기 전에 한 번 실행)
// - 토큰은 GitHub Secrets의 NOTION_TOKEN에서만 읽어요. 코드나 결과물에는 절대 남지 않아요.
// - 기본은 "발행" 체크된 글만 가져와요. PREVIEW=1 일 때만 초안까지 가져와요.
// - 노션 이미지 주소는 1시간짜리 출입증이라, 여기서 바로 내려받아 사이트 안에 넣어요.
import { Client } from '@notionhq/client';
import { NotionToMarkdown } from 'notion-to-md';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error('NOTION_TOKEN이 없어요. (GitHub Secrets에 넣었는지 확인)'); process.exit(1); }
const PREVIEW = process.env.PREVIEW === '1';

// 노션 표 세 개 (데이터 소스 ID). 표를 새로 만들면 여기에 추가해요.
const SOURCES = {
  notes: '42bef101-0cdf-81ac-93c5-000b3a6d23ea', // 배운 것
  lab: '42bef101-0cdf-81de-8391-000b10474952',   // 실험실
  words: '42bef101-0cdf-815d-adfb-000b2ba4ea83', // 그거 뭐라더라
};

const notion = new Client({ auth: TOKEN, ...(process.env.NOTION_BASE_URL ? { baseUrl: process.env.NOTION_BASE_URL } : {}) }); // baseUrl은 연습용 가짜 서버 테스트 때만
const n2m = new NotionToMarkdown({ notionClient: notion });

const IMG_DIR = 'public/images/notion';
await mkdir(IMG_DIR, { recursive: true });
const already = new Set(existsSync(IMG_DIR) ? await readdir(IMG_DIR) : []);

// ---- 속성 읽기 ----
const text = rt => (rt ?? []).map(t => t.plain_text).join('');
function prop(p) {
  if (!p) return null;
  switch (p.type) {
    case 'title': return text(p.title);
    case 'rich_text': return text(p.rich_text);
    case 'checkbox': return p.checkbox;
    case 'date': return p.date?.start ?? null;
    case 'select': return p.select?.name ?? null;
    case 'url': return p.url;
    case 'relation': return p.relation.map(r => r.id);
    case 'created_time': return p.created_time;
    case 'number': return p.number;
    default: return null;
  }
}

// ---- 이미지: 내려받아서 webp로, 이름은 파일 고유 주소로 정해서 다음 굽기 때 다시 안 받기 ----
async function localizeImages(md) {
  const re = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
  let out = md;
  for (const [all, alt, url] of [...md.matchAll(re)]) {
    const key = createHash('sha1').update(url.split('?')[0]).digest('hex').slice(0, 16);
    const name = `${key}.webp`;
    if (!already.has(name)) {
      const res = await fetch(url);
      if (!res.ok) { console.warn(`이미지 실패 (${res.status}): ${alt || key}`); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      try {
        await sharp(buf, { animated: true }).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 85 }).toFile(`${IMG_DIR}/${name}`);
      } catch { await writeFile(`${IMG_DIR}/${name}`, buf); }
      already.add(name);
    }
    const cleanAlt = /\.(png|jpe?g|gif|webp)$/i.test(alt) ? "" : alt; // 파일 이름은 대체 텍스트로 안 써요
    out = out.replace(all, `![${cleanAlt}](images/notion/${name})`);
  }
  return out;
}

async function body(pageId) {
  const blocks = await n2m.pageToMarkdown(pageId);
  const md = n2m.toMarkdownString(blocks).parent ?? '';
  return localizeImages(md.trim());
}

async function queryAll(id) {
  const rows = []; let cursor;
  do {
    const r = await notion.dataSources.query({
      data_source_id: id, start_cursor: cursor, page_size: 100,
      filter: PREVIEW ? undefined : { property: '발행', checkbox: { equals: true } },
    });
    rows.push(...r.results); cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor);
  return rows;
}

const out = {};
for (const [kind, id] of Object.entries(SOURCES)) {
  const rows = await queryAll(id);
  out[kind] = [];
  for (const page of rows) {
    const item = { id: page.id };
    for (const [k, v] of Object.entries(page.properties)) item[k] = prop(v);
    if (!item.주소) { console.warn(`주소가 비어 있어서 건너뛰어요: ${item.제목 ?? item.이름 ?? page.id}`); continue; }
    if (kind === 'notes') item.작성일 ??= page.created_time.slice(0, 10);
    if (kind === 'lab') { item.시작일 ??= page.created_time.slice(0, 10); item['배운 것'] ??= []; }
    if (kind === 'words') { item.작성일 ??= page.created_time.slice(0, 10); item['만든 시각'] ??= page.created_time; }
    let md = await body(page.id);
    if (kind === 'words') {
      // 용어집: 본문 첫 이미지를 카드 썸네일로 쓰고, 본문에서는 빼요
      const first = md.match(/^!\[[^\]]*\]\((images\/notion\/[^)]+)\)\s*$/m);
      item.썸네일 = first ? first[1] : null;
      if (first) md = md.replace(first[0], '').trim();
    }
    item.본문 = md;
    out[kind].push(item);
  }
  console.log(`${kind}: ${out[kind].length}개`);
}

await mkdir('data', { recursive: true });
await writeFile('data/notion.json', JSON.stringify(out, null, 1));
console.log(PREVIEW ? '초안 포함해서 가져왔어요 (미리보기용)' : '발행된 글만 가져왔어요');
