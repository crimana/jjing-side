import { defineConfig } from 'astro/config';
// 미리보기용: 파일 방식 주소 + CSS를 각 페이지에 넣기
export default defineConfig({ build: { format: 'file', inlineStylesheets: 'always' } });
