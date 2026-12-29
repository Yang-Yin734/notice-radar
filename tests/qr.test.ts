import assert from 'node:assert/strict';
import test from 'node:test';
import { QR_CLIENT_JS, renderQrSvg } from '../src/core/qr.ts';

test('零依赖 QR SVG：可解析且能编码短链接与带中文参数的分院直达链接', () => {
  const fn = new Function(`${QR_CLIENT_JS}\nreturn renderQrSvg;`) as () => (t: string, s?: number) => string;
  assert.equal(typeof fn(), 'function');

  const shortSvg = renderQrSvg('https://yang-yin734.github.io/notice-radar-site/', 180);
  assert.match(shortSvg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(shortSvg, /width="180" height="180"/);
  assert.match(shortSvg, /<path d="M/);

  const longUrl =
    'https://yang-yin734.github.io/notice-radar-site/?school=uestc&unit=' +
    encodeURIComponent('数学科学学院');
  const longSvg = renderQrSvg(longUrl, 196);
  assert.match(longSvg, /^<svg /);
  assert.ok(longSvg.length > shortSvg.length, '更长的 URL 应生成更大矩阵版本');
});
