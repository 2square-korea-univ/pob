import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * 서버 밖으로 요청을 보내는 코드가 어디에 있는지 못 박는다. 새 자리가 생기면 여기서 떨어진다 — 사용자의 글이나 그림을 보내는
 * 것이면 요청 바로 앞에서 동의를 다시 묻고(ai/consent.ts allows), aiConsent.test.ts의 0건 시험에 길을 더한 뒤 목록에 넣는다.
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

const FILES = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => {
    const code = readFileSync(path.join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/ .*$/gm, '');
    return { file: file.split(path.sep).join('/'), code };
  });
const having = (pattern: RegExp) => FILES.filter(({ code }) => pattern.test(code)).map(({ file }) => file).sort();

describe('밖으로 나가는 문', () => {
  it('요청을 보내는 파일', () => {
    expect(having(/\bfetch(Impl)?\(|new Anthropic\(|\bhttps?\.(request|get)\(|\bWebSocket\(|from '(axios|undici|openai|got|node-fetch)'/)).toEqual([
      'accounts/identity.ts', // 로그인 제공자의 공개 키를 받는다 — 보내는 것 없음
      'avatar/imageClient.ts', // OpenAI 이미지 — edit()가 묻는다
      'llm/claudeProvider.ts', // 동의 글에 없는 곳 — generate()가 묻고, 켜 두어도 부르지 않는다
      'llm/jev/client.ts', // Treg·OpenRouter — 부르는 쪽(jev/decider.ts)이 묻는다
      'llm/localProvider.ts', // 이 컴퓨터가 아니면 동의 글에 없는 곳
      'llm/openai/client.ts', // OpenAI 글 — create()가 묻는다
    ]);
  });

  it('외부 AI 클라이언트를 만들거나 꺼내 쓰는 파일', () => {
    expect(having(/new (OpenAiResponsesClient|OpenAiImageGenerator|TregJevClient|OpenRouterJevClient|ClaudeAdventureProvider|LocalAdventureProvider)\(|getOpenAiClient\(/)).toEqual([
      'index.ts', // 하루 상한을 켤지와 셀카 그림 생성기 — createApp에 넘긴다
      'llm/index.ts',
      'llm/jev/index.ts',
      'llm/openai/index.ts',
      'llm/stats.ts',
    ]);
  });

  it('허락을 늘 된다고 지어내는 자리가 없다', () => {
    expect(having(/still(Overseas|Allowed)\s*[:=]\s*\(\)\s*=>\s*true|\(\)\s*=>\s*true\s*\)/)).toEqual([]);
  });
});
