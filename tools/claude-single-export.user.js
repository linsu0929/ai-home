// ==UserScript==
// @name         Claude 单窗口对话导出
// @namespace    aihome.tools
// @version      1.1
// @description  在 claude.ai 对话页面添加一个导出按钮，把当前这一个窗口的对话单独导出为 TXT / Markdown / JSON（带时间戳，可含思考链）
// @author       林烁
// @homepageURL  https://github.com/linsu0929/ai-home
// @updateURL    https://raw.githubusercontent.com/linsu0929/ai-home/main/tools/claude-single-export.user.js
// @downloadURL  https://raw.githubusercontent.com/linsu0929/ai-home/main/tools/claude-single-export.user.js
// @match        https://claude.ai/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ═══════════ 可改配置（改完 Ctrl+S 保存即生效）═══════════
  // 导出文件里显示的名字。想换成你们俩的名字，改下面两行引号里的字就行。
  const LABEL_HUMAN = '我';          // 你的名字
  const LABEL_ASSISTANT = 'Claude'; // TA 的名字
  const INCLUDE_THINKING = true;    // 是否导出思考链（true=带上，false=不带）
  // ═══════════════════════════════════════════════════════

  let orgId = null;

  function getConversationId() {
    const m = location.pathname.match(/\/chat\/([0-9a-f-]{36})/);
    return m ? m[1] : null;
  }

  async function getOrgId() {
    if (orgId) return orgId;
    const res = await fetch('/api/organizations', { credentials: 'include' });
    if (res.status === 401 || res.status === 403) throw new Error('登录状态失效了，请刷新页面重新登录 claude.ai 再试');
    if (!res.ok) throw new Error('拿不到账号信息（错误码 ' + res.status + '），刷新页面再试一次');
    const orgs = await res.json();
    const org = orgs.find(o => (o.capabilities || []).includes('chat')) || orgs[0];
    if (!org) throw new Error('没有找到账号的组织信息，刷新页面再试一次');
    orgId = org.uuid;
    return orgId;
  }

  async function fetchConversation(convId) {
    const oid = await getOrgId();
    const url = `/api/organizations/${oid}/chat_conversations/${convId}?tree=True&rendering_mode=messages&render_all_tools=true`;
    const res = await fetch(url, { credentials: 'include' });
    if (res.status === 401 || res.status === 403) throw new Error('登录状态失效了，请刷新页面重新登录 claude.ai 再试');
    if (res.status === 404) throw new Error('找不到这个对话，确认没走错账号后刷新再试');
    if (!res.ok) throw new Error('拿不到对话内容（错误码 ' + res.status + '），刷新页面再试一次');
    return res.json();
  }

  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function messageParts(msg) {
    const texts = [];
    const thinkings = [];
    if (Array.isArray(msg.content) && msg.content.length) {
      for (const block of msg.content) {
        if (block.type === 'text' && block.text) texts.push(block.text);
        else if (block.type === 'thinking' && (block.thinking || block.text)) thinkings.push(block.thinking || block.text);
      }
    }
    if (!texts.length && msg.text) texts.push(msg.text);
    return { text: texts.join('\n\n'), thinking: thinkings.join('\n\n') };
  }

  function toTXT(conv) {
    const lines = [];
    lines.push(`【${conv.name || '未命名对话'}】`);
    lines.push(`创建时间：${fmtTime(conv.created_at)}`);
    lines.push('='.repeat(40), '');
    for (const msg of conv.chat_messages || []) {
      const who = msg.sender === 'human' ? LABEL_HUMAN : LABEL_ASSISTANT;
      const { text, thinking } = messageParts(msg);
      lines.push(`—— ${who} · ${fmtTime(msg.created_at)} ——`);
      if (INCLUDE_THINKING && thinking) lines.push(`〔思考〕${thinking}`, '');
      lines.push(text || '(空)', '');
    }
    return lines.join('\n');
  }

  function toMarkdown(conv) {
    const lines = [];
    lines.push(`# ${conv.name || '未命名对话'}`);
    lines.push(`> 创建时间：${fmtTime(conv.created_at)}`, '');
    for (const msg of conv.chat_messages || []) {
      const who = msg.sender === 'human' ? LABEL_HUMAN : LABEL_ASSISTANT;
      const { text, thinking } = messageParts(msg);
      lines.push(`### ${who} · ${fmtTime(msg.created_at)}`, '');
      if (INCLUDE_THINKING && thinking) {
        lines.push('<details><summary>💭 思考链</summary>', '', thinking, '', '</details>', '');
      }
      lines.push(text || '*(空)*', '');
    }
    return lines.join('\n');
  }

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function safeName(s) {
    return (s || '对话').replace(/[\\/:*?"<>|]/g, '_').slice(0, 50);
  }

  async function doExport(format) {
    const convId = getConversationId();
    if (!convId) { alert('现在停在首页或列表页。请先点进一个具体的对话窗口，再点导出。'); return; }
    setStatus('导出中…');
    try {
      const conv = await fetchConversation(convId);
      const name = safeName(conv.name);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'txt') download(`${name}_${stamp}.txt`, toTXT(conv), 'text/plain');
      else if (format === 'md') download(`${name}_${stamp}.md`, toMarkdown(conv), 'text/markdown');
      else download(`${name}_${stamp}.json`, JSON.stringify(conv, null, 2), 'application/json');
      setStatus('✅ 已导出');
    } catch (e) {
      console.error(e);
      setStatus('❌ ' + e.message);
      alert('导出失败：' + e.message);
    }
    setTimeout(() => setStatus(''), 3000);
  }

  // ===== 界面 =====
  let statusEl = null;
  function setStatus(t) { if (statusEl) statusEl.textContent = t; }

  function buildUI() {
    if (document.getElementById('aihome-export-box')) return;
    const box = document.createElement('div');
    box.id = 'aihome-export-box';
    box.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:99999;display:flex;flex-direction:column;gap:6px;align-items:flex-end;font-size:13px;';

    const menu = document.createElement('div');
    menu.style.cssText = 'display:none;flex-direction:column;gap:6px;';
    for (const [label, fmt] of [['导出 TXT', 'txt'], ['导出 Markdown', 'md'], ['导出 JSON', 'json']]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'padding:8px 14px;border:none;border-radius:10px;background:#2c2c2c;color:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3);';
      b.onclick = () => { menu.style.display = 'none'; doExport(fmt); };
      menu.appendChild(b);
    }

    statusEl = document.createElement('div');
    statusEl.style.cssText = 'color:#888;background:rgba(255,255,255,.85);border-radius:8px;padding:2px 8px;';

    const main = document.createElement('button');
    main.textContent = '📥 导出本窗口';
    main.style.cssText = 'padding:10px 16px;border:none;border-radius:12px;background:#bd5d3a;color:#fff;font-weight:bold;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.35);';
    main.onclick = () => { menu.style.display = menu.style.display === 'none' ? 'flex' : 'none'; };

    box.appendChild(statusEl);
    box.appendChild(menu);
    box.appendChild(main);
    document.body.appendChild(box);
  }

  buildUI();
  setInterval(buildUI, 2000); // 页面是单页应用，路由切换后确保按钮还在
})();
