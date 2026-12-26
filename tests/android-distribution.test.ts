import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

function expectedVersionCode(version: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  assert.ok(m, `package.json version 格式非法：${version}`);
  return Number(m[1]) * 100000 + Number(m[2]) * 1000 + Number(m[3]);
}

test('Android 分发配置：确定性版本号、关闭加密依赖块、隔离 direct/fdroid 变体', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const wantCode = expectedVersionCode(pkg.version);
  const gradle = fs.readFileSync('android/app/build.gradle', 'utf8');

  assert.match(gradle, new RegExp(`versionName\\s+"${pkg.version.replaceAll('.', '\\.')}"`));
  assert.match(gradle, new RegExp(`versionCode\\s+${wantCode}\\b`));
  assert.match(gradle, /includeInApk\s*=\s*false/);
  assert.match(gradle, /includeInBundle\s*=\s*false/);
  assert.match(gradle, /direct\s*\{[\s\S]*?ENABLE_SELF_UPDATE",\s*"true"/);
  assert.match(gradle, /fdroid\s*\{[\s\S]*?ENABLE_SELF_UPDATE",\s*"false"/);

  const fdroidManifest = fs.readFileSync('android/app/src/fdroid/AndroidManifest.xml', 'utf8');
  assert.match(fdroidManifest, /REQUEST_INSTALL_PACKAGES"[^>]*tools:node="remove"/);
  assert.match(fdroidManifest, /FOREGROUND_SERVICE"[^>]*tools:node="remove"/);
  assert.match(fdroidManifest, /UpdateDownloadService"[^>]*tools:node="remove"/);

  const fdroidNsc = fs.readFileSync('android/app/src/fdroid/res/xml/network_security_config.xml', 'utf8');
  assert.match(fdroidNsc, /cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(fdroidNsc, /cleartextTrafficPermitted="true"/);
});

test('Fastlane 元数据与 F-Droid 配方齐全且符合商店长度限制', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const wantCode = expectedVersionCode(pkg.version);

  for (const locale of ['zh-CN', 'en-US']) {
    const base = path.join('fastlane', 'metadata', 'android', locale);
    const title = fs.readFileSync(path.join(base, 'title.txt'), 'utf8').trim();
    const shortDesc = fs.readFileSync(path.join(base, 'short_description.txt'), 'utf8').trim();
    const fullDesc = fs.readFileSync(path.join(base, 'full_description.txt'), 'utf8').trim();
    const changelogPath = path.join(base, 'changelogs', `${wantCode}.txt`);
    const changelogBuf = fs.readFileSync(changelogPath);

    assert.ok(title.length > 0 && title.length <= 30, `${locale} title 长度超限：${title.length}`);
    assert.ok(shortDesc.length > 0 && shortDesc.length <= 80, `${locale} short_description 长度超限：${shortDesc.length}`);
    assert.ok(fullDesc.length > 0, `${locale} full_description 不能为空`);
    assert.ok(changelogBuf.length > 0 && changelogBuf.length <= 500, `${locale} changelog 字节数超限：${changelogBuf.length}`);

    assert.ok(fs.existsSync(path.join(base, 'images', 'icon.png')), `${locale} 缺少 icon.png`);
    const shotsDir = path.join(base, 'images', 'phoneScreenshots');
    const shots = fs.readdirSync(shotsDir).filter((f) => f.endsWith('.png'));
    assert.ok(shots.length >= 3, `${locale} 手机截图少于 3 张`);
  }

  const recipe = fs.readFileSync('deploy/fdroid/io.github.yangyin734.noticeradar.yml', 'utf8');
  assert.match(recipe, new RegExp(`CurrentVersion:\\s*${pkg.version.replaceAll('.', '\\.')}\\b`));
  assert.match(recipe, new RegExp(`CurrentVersionCode:\\s*${wantCode}\\b`));
  assert.match(recipe, /gradle:\s*\n\s*-\s*fdroid/);
  assert.match(recipe, /prebuild:\s*cd \.\.\/\.\. && node tools\/prepare-android-assets\.mjs/);
});
