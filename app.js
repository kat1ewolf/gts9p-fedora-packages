// SPDX-License-Identifier: MIT
// Package browser for the GTS9P dnf repository: reads repos.json and each
// repository's packages.json (written by scripts/publish-packages.py).
"use strict";

const main = document.getElementById("main");
let repos = [];
const cache = {};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function size(n) {
  const u = ["B", "KiB", "MiB", "GiB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(1) : n) + " " + u[i];
}

function date(t) {
  return new Date(t * 1000).toISOString().slice(0, 10);
}

async function load(path) {
  if (!cache[path]) {
    const r = await fetch(path + "/packages.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(path + ": " + r.status);
    cache[path] = await r.json();
  }
  return cache[path];
}

function repoFor(release, arch) {
  return repos.find(r => r.release === release && r.arch === arch) || repos[0];
}

function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  if (parts[0] === "pkg" && parts.length >= 4) return showPackage(parts[1], parts[2], parts[3]);
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  return showList(q.get("repo"), q.get("q") || "");
}

async function showList(repoPath, query) {
  const repo = repos.find(r => r.path === repoPath) || repos[0];
  const data = await load(repo.path);
  const current = data.packages.filter(p => p.current);

  main.innerHTML = `
    <div class="install">
      <strong>Use this repository</strong> on a Galaxy Tab S9+ running Fedora.
      The port's images already include it; to add it by hand:
      <pre class="mono">sudo dnf config-manager addrepo --from-repofile=${esc(new URL("gts9p.repo", location.href))}
sudo dnf upgrade --refresh</pre>
    </div>
    <div class="controls">
      <input id="q" type="search" placeholder="Search names and summaries" value="${esc(query)}" aria-label="Search">
      <select id="repo" aria-label="Repository">
        ${repos.map(r => `<option value="${esc(r.path)}" ${r === repo ? "selected" : ""}>Fedora ${esc(r.release)} · ${esc(r.arch)}</option>`).join("")}
      </select>
    </div>
    <p class="muted small" id="count"></p>
    <div class="table-wrap"><table>
      <thead><tr>
        <th data-k="name">Name</th><th data-k="evr">Version</th>
        <th data-k="summary" class="hide-sm">Description</th>
        <th data-k="buildtime">Built</th>
      </tr></thead>
      <tbody id="rows"></tbody>
    </table></div>`;

  let sortKey = "name", asc = true;
  const input = document.getElementById("q");
  function render() {
    const q = input.value.trim().toLowerCase();
    const rows = current
      .filter(p => !q || p.name.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q))
      .sort((a, b) => {
        const x = a[sortKey], y = b[sortKey];
        const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y));
        return asc ? c : -c;
      });
    document.getElementById("rows").innerHTML = rows.map(p => `
      <tr>
        <td><a href="#/pkg/${esc(repo.release)}/${esc(repo.arch)}/${encodeURIComponent(p.name)}">${esc(p.name)}</a></td>
        <td class="ver mono">${esc(p.evr)}</td>
        <td class="hide-sm">${esc(p.summary)}</td>
        <td class="ver">${date(p.buildtime)}</td>
      </tr>`).join("");
    document.getElementById("count").textContent =
      `${rows.length} of ${current.length} packages · updated ${date(data.updated)}`;
  }
  input.addEventListener("input", () => {
    history.replaceState(null, "", `#/?repo=${encodeURIComponent(repo.path)}&q=${encodeURIComponent(input.value)}`);
    render();
  });
  document.getElementById("repo").addEventListener("change", e => {
    location.hash = `#/?repo=${encodeURIComponent(e.target.value)}`;
  });
  main.querySelectorAll("th[data-k]").forEach(th => th.addEventListener("click", () => {
    asc = sortKey === th.dataset.k ? !asc : true;
    sortKey = th.dataset.k;
    render();
  }));
  render();
}

async function showPackage(release, arch, name) {
  const repo = repoFor(release, arch);
  const data = await load(repo.path);
  const builds = data.packages.filter(p => p.name === name);
  const p = builds.find(b => b.current) || builds[0];
  if (!p) {
    main.innerHTML = `<p>No package <strong>${esc(name)}</strong>. <a href="#/">All packages</a></p>`;
    return;
  }
  const link = n => {
    const base = n.split(/[ (]/)[0];
    return data.packages.some(x => x.name === base && x.current)
      ? `<a href="#/pkg/${esc(release)}/${esc(arch)}/${encodeURIComponent(base)}">${esc(n)}</a>` : esc(n);
  };
  const list = (title, items) => items.length
    ? `<h2>${title} (${items.length})</h2><ul class="cols">${items.map(i => `<li class="mono">${link(i)}</li>`).join("")}</ul>` : "";
  const requiredBy = data.packages.filter(x => x.current && x.requires.some(r => r === name || p.provides.includes(r)))
    .map(x => x.name).filter(n => n !== name);

  main.innerHTML = `
    <p class="small"><a href="#/?repo=${encodeURIComponent(repo.path)}">← All packages</a></p>
    <h1>${esc(p.name)} <span class="muted mono">${esc(p.evr)}</span></h1>
    <p>${esc(p.summary)}</p>
    <p><a class="button" href="${esc(p.download)}">Download RPM</a>
       <span class="muted small">Prefer <code>sudo dnf install ${esc(p.name)}</code></span></p>
    <dl class="meta">
      <dt>Repository</dt><dd>Fedora ${esc(data.release)} · ${esc(data.arch)}</dd>
      <dt>Architecture</dt><dd>${esc(p.arch)}</dd>
      <dt>License</dt><dd>${esc(p.license)}</dd>
      ${p.url ? `<dt>Upstream</dt><dd><a href="${esc(p.url)}">${esc(p.url)}</a></dd>` : ""}
      <dt>Source</dt><dd class="mono">${esc(p.source)} · <a href="${esc(data.source)}">port repository</a></dd>
      <dt>Built</dt><dd>${date(p.buildtime)}</dd>
      <dt>Package size</dt><dd>${size(p.size)}</dd>
      <dt>Installed size</dt><dd>${size(p.installed_size)}</dd>
      ${builds.length > 1 ? `<dt>Older builds</dt><dd>${builds.filter(b => b !== p).map(b =>
        `<a class="mono" href="${esc(b.download)}">${esc(b.evr)}</a>`).join(", ")}
        <span class="muted small">(sudo dnf downgrade ${esc(p.name)})</span></dd>` : ""}
    </dl>
    <h2>Description</h2>
    <p class="desc">${esc(p.description)}</p>
    ${list("Dependencies", p.requires)}
    ${list("Required by", requiredBy)}
    ${list("Provides", p.provides)}
    ${list("Obsoletes", p.obsoletes)}
    ${list("Conflicts", p.conflicts)}
    ${p.changelog.length ? `<h2>Changelog</h2><pre class="log mono">${esc(p.changelog.join("\n\n"))}</pre>` : ""}
    <h2>Files (${p.files.length})</h2>
    <details><summary>Show the file list</summary><pre class="log mono">${esc(p.files.join("\n"))}</pre></details>`;
  window.scrollTo(0, 0);
}

async function start() {
  try {
    const r = await fetch("repos.json", { cache: "no-cache" });
    repos = await r.json();
    if (!repos.length) throw new Error("no repositories");
    await route();
  } catch (e) {
    main.innerHTML = `<p>Could not load the package list (${esc(e.message)}).</p>`;
  }
}

window.addEventListener("hashchange", () => route().catch(e => {
  main.innerHTML = `<p>Could not load the package list (${esc(e.message)}).</p>`;
}));
start();
