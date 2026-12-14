/** 업무계획 도움말 영상 녹화 공용 — 로그인, 가짜 커서, 천천히 움직이기 */
import { chromium } from 'playwright-core';
export const BASE = process.env.BASE ?? 'http://localhost:3050';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
// 1600px 보다 좁으면 업무계획 윗줄(보기 전환·필터)이 두 줄이 된다
export const VIEW = { width: 1680, height: 1012 };

const CURSOR = `(() => {
  if (window.__fakeCursor) return; window.__fakeCursor = 1;
  const add = () => {
    // 녹화 브라우저는 스크롤바를 숨긴다 — 남겨 둔 스크롤바 자리(scrollbar-gutter)가 오른쪽 빈 띠로 찍히지 않게
    const st = document.createElement('style'); st.textContent = 'html{scrollbar-gutter:auto!important}'; document.head.appendChild(st);
    const c = document.createElement('div');
    c.id='__cur';
    c.style.cssText='position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-3px,-2px)';
    c.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1 3.8 7.5-2.6 1.3-3.8-7.5L5 19z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    document.body.appendChild(c);
    const mv = (e) => { c.style.left=e.clientX+'px'; c.style.top=e.clientY+'px'; };
    addEventListener('mousemove', mv, true); addEventListener('dragover', mv, true); addEventListener('drag', (e)=>{ if(e.clientX||e.clientY) mv(e); }, true);
    addEventListener('mousedown', (e) => {
      const r=document.createElement('div');
      r.style.cssText='position:fixed;z-index:2147483646;pointer-events:none;border-radius:50%;border:3px solid rgba(13,148,136,.8);width:10px;height:10px;left:'+(e.clientX-5)+'px;top:'+(e.clientY-5)+'px;transition:all .45s ease-out;opacity:1';
      document.body.appendChild(r); requestAnimationFrame(()=>{ r.style.width=r.style.height='40px'; r.style.left=(e.clientX-20)+'px'; r.style.top=(e.clientY-20)+'px'; r.style.opacity='0'; });
      setTimeout(()=>r.remove(),600);
    }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
})();`;

export async function open({ video, id = 'test1', pw = 'rec-1234' } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], ...(process.env.SHOW_SCROLLBARS ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}) });
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, ...(video ? { recordVideo: { dir: video, size: VIEW } } : {}) });
  const t0 = Date.now();
  await ctx.addInitScript(CURSOR);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[autocomplete="username"]', { timeout: 30000 });
  await page.fill('input[autocomplete="username"]', id);
  await page.fill('input[autocomplete="current-password"]', pw);
  await page.click('button:has-text("로그인")');
  await page.waitForSelector('input[autocomplete="current-password"]', { state: 'detached', timeout: 15000 }).catch(async (e) => { console.log(await page.locator('body').innerText().then(t=>t.slice(0,400))); throw e; });
  // 사용법 창은 닫아 두고, 부서는 테스트 부서만
  await page.evaluate(() => { localStorage.setItem('workPlan.guideSeen', '1'); localStorage.setItem('workPlan.dept', '테스트'); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { history.pushState({}, '', '/gw/work-plan'); dispatchEvent(new PopStateEvent('popstate')); });
  await page.waitForTimeout(4000);
  return { browser, ctx, page, t0 };
}

let pos = { x: VIEW.width / 2, y: VIEW.height / 2 };
export async function glide(page, x, y, ms = 600) {
  const steps = Math.max(8, Math.round(ms / 16));
  await page.mouse.move(x, y, { steps }); pos = { x, y };
}
export async function center(loc) {
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const b = await loc.boundingBox(); if (!b) throw new Error('보이지 않음');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}
export async function clickOn(page, loc, pause = 500) {
  const { x, y } = await center(loc); await glide(page, x, y); await page.waitForTimeout(250);
  await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(pause);
}
export async function typeSlow(page, text) { await page.keyboard.type(text, { delay: 90 }); }

/**
 * 고화질 녹화 — 녹화 도구(recordVideo)는 화질이 낮아(VP8 1Mbps) 글자가 번지고 색이 바랜다.
 * 브라우저 화면을 PNG 로 받아 두었다가 ffmpeg 로 묶는다. stop() 이 ffconcat 목록 파일 경로를 돌려준다.
 */
export async function startCapture(page, dir) {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = `${dir}/f${String(frames.length).padStart(5, '0')}.png`;
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return async function stop() {
    const end = Date.now() / 1000;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    const lines = ['ffconcat version 1.0'];
    frames.forEach((f, i) => {
      const next = i + 1 < frames.length ? frames[i + 1].t : Math.max(end, f.t + 0.5);
      lines.push(`file '${f.file}'`, `duration ${Math.max(0.01, next - f.t).toFixed(3)}`);
    });
    if (frames.length) lines.push(`file '${frames[frames.length - 1].file}'`);
    const list = `${dir}/list.txt`;
    writeFileSync(list, lines.join('\n'));
    return { list, count: frames.length };
  };
}
