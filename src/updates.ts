/** A release on GitHub, without anything else the API sends. */
export type Update = { version: string; url: string; notes: string; prerelease: boolean; assets?: { name: string; url: string; size: number }[] };

/** Compare two dotted versions, including common prerelease suffixes. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => {
    const match = /^v?(\d+(?:\.\d+)*)(?:[-.]?((?:alpha|beta|rc|preview|dev)(?:[.-]?\d+)*))?(?:\+.*)?$/i.exec(version.trim());
    if (!match) return null;
    return { numbers: match[1].split('.').map(Number), pre: match[2]?.toLowerCase().split(/[.-]/).map(part => /^\d+$/.test(part) ? Number(part) : ({ dev: -4, alpha: -3, beta: -2, preview: -1, rc: 0 }[part] ?? -1)) || [] };
  };
  const left = parts(a), right = parts(b); if (!left || !right) return 0;
  for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i++) {
    const difference = (left.numbers[i] || 0) - (right.numbers[i] || 0); if (difference) return difference;
  }
  // A release is newer than its prereleases; an empty suffix is not the same as a suffix of zero.
  if (!left.pre.length || !right.pre.length) return right.pre.length - left.pre.length;
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i++) {
    const difference = (left.pre[i] ?? -1) - (right.pre[i] ?? -1); if (difference) return difference;
  }
  return 0;
}

/** Gets the newest release newer than the running version. Drafts and odd entries are ignored. */
export async function lookForUpdate(current: string, fetchImpl: typeof fetch = fetch): Promise<Update | null> {
  const response = await fetchImpl('https://api.github.com/repos/JaeSwiftxyz/Agent-Pip/releases?per_page=20', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Agent-Pip' }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`GitHub could not check for updates (${response.status}).`);
  const releases = await response.json(); if (!Array.isArray(releases)) throw new Error('GitHub did not return a list of releases.');
  const found = releases.filter(release => release && typeof release.tag_name === 'string' && /^https:\/\/github\.com\/JaeSwiftxyz\/Agent-Pip\/releases\/tag\//.test(release.html_url) && !release.draft && compareVersions(release.tag_name.replace(/^v/, ''), current) > 0)
    .sort((a, b) => compareVersions(a.tag_name, b.tag_name));
  const release = found.at(-1); if (!release) return null;
  return { version: release.tag_name.replace(/^v/, ''), url: release.html_url, notes: typeof release.body === 'string' ? release.body.slice(0, 20_000) : '', prerelease: release.prerelease === true,
    assets: (Array.isArray(release.assets) ? release.assets : []).filter(asset => asset && typeof asset.name === 'string' && typeof asset.browser_download_url === 'string' && /^https:\/\/github\.com\/JaeSwiftxyz\/Agent-Pip\/releases\/download\//.test(asset.browser_download_url)).map(asset => ({ name: asset.name, url: asset.browser_download_url, size: Number(asset.size) || 0 })) };
}
