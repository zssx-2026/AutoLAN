'use strict';

function parseVersion(v) {
  return String(v || '0.0.0').replace(/^v/i, '').split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

async function fetchJson(url, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'Accept': 'application/json', 'User-Agent': 'InfinityAutoLAN' } });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkForUpdates(store, logger, currentVersion) {
  const urls = store.get().update.manifestUrls || [];
  for (const url of urls) {
    const data = await fetchJson(url);
    if (!data) continue;
    const latest = data.version || (data.tag_name ? String(data.tag_name).replace(/^v/i, '') : '');
    if (!latest) continue;
    const hasUpdate = compareVersions(latest, currentVersion) > 0;
    logger.info('update', `检查更新: 当前 ${currentVersion}，最新 ${latest} (${url})`);
    return {
      ok: true, hasUpdate, current: currentVersion, latest,
      url: data.url || data.html_url || data.download || '', notes: data.notes || data.body || '', publishedAt: data.publishedAt || data.published_at || '', source: url,
    };
  }
  logger.warn('update', '检查更新失败：无法获取版本信息');
  return { ok: false, hasUpdate: false, current: currentVersion, latest: currentVersion, error: '无法连接更新服务器' };
}

module.exports = { checkForUpdates, compareVersions };
