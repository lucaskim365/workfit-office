/**
 * 업무계획 도움말 영상 녹화 — 개발 서버(3050)·개발 DB·테스터A 계정.
 *   node .claude/skills/run-app/rec-workplan-help.mjs [장면키...]
 * 결과: public/help/workplan/<키>.mp4  (VP9 webm 은 Chrome 에서 decode error — H.264 mp4 로)  (녹화 중 만든 테스터A 일정은 끝나고 지운다: cleanup)
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { cleanup, grantOutside, revokeOutside, seedTesters } from './rec-cleanup.mjs';
import { open, glide, center, clickOn, typeSlow, startCapture } from './rec-lib.mjs';

const RAW = process.env.RAW ?? 'C:/Users/user/AppData/Local/Temp/workfit-help-raw';
const OUT = 'public/help/workplan';
const FFMPEG = 'C:/ffmpeg-2026-07-20-git-c23123630e-full_build/bin/ffmpeg.exe';
mkdirSync(OUT, { recursive: true });

const dlg = (page) => page.locator('[role="dialog"]').last();
const addBtn = (page, d) => page.locator(`[aria-label="12월 ${d}일 일정 추가"]`).first();
async function openAdd(page, d) {
  const { x, y } = await center(addBtn(page, d));
  await glide(page, x - 60, y + 20, 700); await page.waitForTimeout(300);
  await clickOn(page, addBtn(page, d), 900);
}
async function save(page) { await clickOn(page, dlg(page).getByRole('button', { name: /^저장(하고 초대 보내기)?$/ }), 1800); }
async function dragTo(page, from, to, ctrl = false) {
  await glide(page, from.x, from.y, 600); await page.waitForTimeout(300);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 4, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 45 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  if (ctrl) await page.keyboard.up('Control');
  await page.waitForTimeout(1500);
}
async function gridDrag(page, fromLabel, toLabel) {
  const d = dlg(page);
  // 시간표 가장자리에서 끌면 저절로 스크롤된다 — 고를 구간을 시간표 가운데로 먼저 옮긴다
  await d.getByText(fromLabel, { exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(500);
  const a = await center(d.getByText(fromLabel, { exact: true }).first());
  const b = await center(d.getByText(toLabel, { exact: true }).first());
  const x = a.b.x + a.b.width + 110;
  // 시작은 아래로, 끝은 위로 10분 단위 맞춤 — 줄 바로 아래·위를 누른다
  await dragTo(page, { x, y: a.y + 5 }, { x, y: b.y - 4 });
}
const myCellItem = (page, title) => page.locator('table').getByText(title, { exact: true }).first();

const SCENES = {
  async create(page) {
    await openAdd(page, 15);
    await clickOn(page, dlg(page).getByRole('textbox', { name: '제목' }), 200);
    await typeSlow(page, '견적 검토'); await page.waitForTimeout(400);
    await gridDrag(page, '10:00', '11:00');
    await page.waitForTimeout(600);
    await save(page);
    const done = await center(myCellItem(page, '견적 검토')); await glide(page, done.x, done.y, 600);
    await page.waitForTimeout(1500);
  },
  async 'move-copy'(page) {
    const item = await center(myCellItem(page, '견적 검토'));
    const to16 = await center(addBtn(page, 16));
    await dragTo(page, item, { x: to16.x - 60, y: to16.y + 25 });
    const moved = await center(myCellItem(page, '견적 검토'));
    const to17 = await center(addBtn(page, 17));
    await dragTo(page, moved, { x: to17.x - 60, y: to17.y + 25 }, true);
    await page.waitForTimeout(1200);
  },
  async routine(page) {
    await openAdd(page, 14);
    await clickOn(page, dlg(page).getByRole('textbox', { name: '제목' }), 200);
    await typeSlow(page, '아침 메일 확인'); await page.waitForTimeout(300);
    await gridDrag(page, '10:00', '11:00');
    const sel = dlg(page).locator('select').first();
    await clickOn(page, sel, 300); await sel.selectOption({ label: '평일마다' }); await page.waitForTimeout(900);
    const until = dlg(page).locator('#work-plan-routine-until');
    await clickOn(page, until, 200); await until.fill('2026-12-18').catch(() => {}); await page.waitForTimeout(1200);
    await save(page); await page.waitForTimeout(1500);
  },
  async meeting(page) {
    await openAdd(page, 17);
    await clickOn(page, dlg(page).getByRole('radio', { name: '회의' }), 700);
    await clickOn(page, dlg(page).getByRole('textbox', { name: '제목' }), 200);
    await typeSlow(page, '신규 사업 기획 회의'); await page.waitForTimeout(300);
    await gridDrag(page, '14:00', '15:00');
    const who = dlg(page).getByRole('textbox', { name: '참석자 검색' });
    for (const name of ['테스터B', '테스터C']) {
      await clickOn(page, who, 200); await typeSlow(page, name); await page.waitForTimeout(600);
      await clickOn(page, dlg(page).locator('button', { hasText: name }).first(), 600);
    }
    await clickOn(page, dlg(page).getByRole('button', { name: '회의실', exact: true }), 700);
    const room = dlg(page).locator('[role="listbox"][aria-label="회의실"] [role="option"]:not([disabled])').first();
    if (await room.count()) await clickOn(page, room, 900);
    await save(page); await page.waitForTimeout(1500);
  },
  async outside(page) {
    await openAdd(page, 18);
    await clickOn(page, dlg(page).getByRole('radio', { name: '출장' }), 900);
    await clickOn(page, dlg(page).getByRole('textbox', { name: '출장지' }), 200); await typeSlow(page, '부산 협력사'); await page.waitForTimeout(300);
    await clickOn(page, dlg(page).getByRole('textbox', { name: '목적' }), 200); await typeSlow(page, '설비 점검'); await page.waitForTimeout(300);
    await clickOn(page, dlg(page).locator('button', { hasText: '1박 2일' }).first(), 900);
    await clickOn(page, dlg(page).locator('button', { hasText: 'KTX·기차' }).first(), 700);
    await save(page); await page.waitForTimeout(1800);
  },
  async memo(page) {
    const cell = page.locator('[aria-label="테스터A 12월 16일 메모 쓰기"], [aria-label="테스터A 12월 16일 메모 고치기"]').first();
    await clickOn(page, cell, 700);
    await clickOn(page, page.getByRole('button', { name: /^체크박스/ }).first(), 300);
    await typeSlow(page, '견적서 회신'); await page.keyboard.press('Enter'); await typeSlow(page, '도면 확인');
    await page.waitForTimeout(500);
    const away = await center(page.getByText('12월 3주차').first());
    await glide(page, away.x, away.y + 40, 600); await page.mouse.down(); await page.mouse.up();
    await page.waitForTimeout(1500);
    await clickOn(page, page.getByRole('checkbox', { name: '완료' }).first().or(page.locator('[aria-label="완료"]').first()), 1500);
  },
  async others(page) {
    const other = page.locator('table').getByText('사업계획 초안', { exact: true }).first();
    await clickOn(page, other, 2200);
    await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    const name = page.locator('table').getByText('테스터C', { exact: true }).first();
    await name.scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
    await clickOn(page, name, 2500);
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  },
};

const only = process.argv.slice(2);
if (!only.length || only.includes('create')) await cleanup();
await seedTesters();
await grantOutside();

for (const key of Object.keys(SCENES)) {
  if (only.length && !only.includes(key)) continue;
  rmSync(RAW, { recursive: true, force: true }); mkdirSync(RAW, { recursive: true });
  const { browser, ctx, page } = await open();
  const stop = await startCapture(page, RAW);
  await page.waitForTimeout(600);
  let ok = true;
  try { await SCENES[key](page); await page.waitForTimeout(800); }
  catch (e) { ok = false; console.log(key, '실패:', e.message.split('\n')[0]); await page.screenshot({ path: `${RAW}/../fail-${key}.png` }); }
  const { list, count } = await stop();
  await ctx.close(); await browser.close();
  if (!ok || !count) continue;
  // 색 범위·색 공간을 표준(BT.709 제한 범위)으로 — 전체 범위(pc)로 두면 Chrome 이 물 빠진 색으로 보여 준다
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-vf', 'fps=25,scale=1680:-2:flags=lanczos:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-profile:v', 'high', '-crf', '20', '-preset', 'slow', '-tune', 'animation',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', '-an', `${OUT}/${key}.mp4`]);
  console.log(key, '완료');
}
await revokeOutside();
console.log('권한 회수');
