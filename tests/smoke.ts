import { chromium } from 'playwright';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = 'http://localhost:4783/';
const errors: string[] = [];

const exe = join(homedir(), 'AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}\n${msg.location().url}:${msg.location().lineNumber}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}\n${err.stack ?? ''}`));

// 1. 首页加载 + 侧边栏
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('.nav-item', { timeout: 10000 });
const navCount = await page.locator('.nav-item').count();
console.log('导航项数量:', navCount);

// 2. 球体页派生指标
await page.locator('[data-page="balloon"]').click();
await page.waitForSelector('.stat');
const statCount = await page.locator('.stat').count();
console.log('球体页指标卡:', statCount);

// 3. 场地页 WebGL canvas
await page.locator('[data-page="site"]').click();
await page.waitForSelector('canvas', { timeout: 10000 });
await page.waitForTimeout(800);
const canvasCount = await page.locator('canvas').count();
console.log('场地页 canvas 数:', canvasCount);

// 4. 气象页 30 天
await page.locator('[data-page="weather"]').click();
await page.waitForSelector('.pill');
const pillCount = await page.locator('.pill').count();
console.log('气象日数量:', pillCount);
const svgCount = await page.locator('svg').count();
console.log('廓线 SVG 图:', svgCount);

// 5. 航迹预演 + Worker
await page.locator('[data-page="simulate"]').click();
await page.waitForSelector('.cmd-editor');
await page.getByRole('button', { name: /开始 Worker 推演/ }).click();
await page.waitForFunction(
  () => document.querySelector('#perf-badge')?.textContent?.includes('ms'),
  { timeout: 15000 },
);
const perf = await page.locator('#perf-badge').textContent();
console.log('Worker 推演性能徽章:', perf);
const simStats = await page.locator('#sim-charts svg').count();
console.log('推演剖面 SVG 数:', simStats);
const mapSvg = await page.locator('#sim-map svg').count();
console.log('平面航迹图:', mapSvg);

// 6. 再推一次验证可复现 toast
await page.getByRole('button', { name: /同输入再推一次/ }).click();
await page.waitForTimeout(1500);

// 7. 存日志
await page.getByRole('button', { name: /存入飞行日志/ }).click();
await page.waitForTimeout(600);

// 8. 火焰/视角页 WebGL
await page.locator('[data-page="render"]').click();
await page.waitForSelector('.viewport canvas', { timeout: 10000 });
await page.getByRole('button', { name: /生成预演航迹并载入/ }).click();
await page.waitForSelector('#hud-state', { timeout: 15000 });
await page.waitForFunction(
  () => !document.querySelector('#hud-state')?.textContent?.includes('未加载'),
  { timeout: 15000 },
);
console.log('三维视景航迹已载入');
await page.getByRole('button', { name: '第一人称吊篮' }).click();
await page.waitForTimeout(500);
await page.getByRole('button', { name: '轨道视角' }).click();

// 9. 降落场规划（Worker 批量积分）
await page.locator('[data-page="landing"]').click();
await page.getByRole('button', { name: /计算可达降落场/ }).click();
await page.waitForSelector('table.data tbody tr', { timeout: 30000 });
const planRows = await page.locator('table.data tbody tr').count();
console.log('降落场方案行数:', planRows);

// 10. 日志页对比
await page.locator('[data-page="logs"]').click();
await page.waitForSelector('table.data tbody tr', { timeout: 10000 });
const logRows = await page.locator('table.data tbody tr').count();
console.log('日志条数:', logRows);
// 详情默认可能已展开（存日志即选中），先收起再点“查看”，验证展开流程
const toggleBtn = page.locator('table.data tbody tr').first().locator('.btn-sm').first();
if ((await toggleBtn.textContent()) === '收起') {
  await toggleBtn.click();
  await page.waitForTimeout(300);
}
await page.getByRole('button', { name: '查看' }).first().click();
await page.waitForTimeout(800);
const detailSvg = await page.locator('main svg').count();
console.log('日志详情 SVG 数:', detailSvg);
const bodyText = await page.locator('main').innerText();
console.log('日志页含详情标题:', bodyText.includes('日志详情'));

// 11. 刷新后 IndexedDB 持久化
await page.reload({ waitUntil: 'networkidle' });
await page.locator('[data-page="logs"]').click();
await page.waitForTimeout(500);
const logRowsAfter = await page.locator('table.data tbody tr').count();
console.log('刷新后日志条数:', logRowsAfter);

console.log('\n浏览器控制台错误:', errors.length ? errors : '无');
await browser.close();
if (errors.length || navCount !== 7 || pillCount !== 30 || planRows === 0 || logRowsAfter === 0) {
  process.exit(1);
}
console.log('✅ 浏览器冒烟测试全部通过');
