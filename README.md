# 찡냐니 옆자리

찡냐니 옆에서 배우고 만든 것을 쌓아두는 곳.

- 글은 노션에서 써요. **발행** 체크한 글만 사이트에 나가요.
- 매일 새벽 4시 17분(한국 시간)에 자동으로 구워요. 급하면 Actions 탭 → **굽기** → **Run workflow**.
- 노션 토큰은 저장소 Settings → Secrets의 `NOTION_TOKEN`에만 있어요. 코드에는 없어요.

## 어디를 고치면 뭐가 바뀌나요

| 고칠 곳 | 바뀌는 것 |
| --- | --- |
| `src/layouts/Base.astro` | 색, 글꼴, 전체 모양 |
| `src/components/Header.astro` | 위쪽 메뉴 |
| `src/components/Pet.astro` | 찡냐니 |
| `src/pages/` | 페이지 구성 |
| `scripts/fetch-notion.mjs` | 노션에서 무엇을 가져올지 |

글꼴: [SUITE](https://github.com/sun-typeface/SUITE) (SIL OFL 1.1) · `fonts/SUITE-LICENSE.txt`
