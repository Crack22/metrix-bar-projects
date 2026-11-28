/* Original native UI renderer; composition only references the reviewed official
 * music/github-repo examples. No upstream implementation is copied.
 * No imports, requests, storage, timers, host calls, or authentication side effects.
 * All timestamps and refresh intervals are milliseconds and seconds, respectively.
 * The controller must keep QR generation and SMS sending explicitly user initiated.
 */
function renderUI(vm, A) {
  vm = vm || {};
  A = A || {};
  const NOTE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17V5l11-2v12M9 9l11-2"/><ellipse cx="6" cy="17" rx="3" ry="3"/><ellipse cx="17" cy="15" rx="3" ry="3"/></svg>';
  const keyAliases = {
      'app-tabs': 'tabs', 'artist-search-button': 'artist-search',
      'login-mode': 'login-modes', 'qr-start': 'start-qr', 'qr-cancel': 'cancel-qr',
      'sms-send': 'send-sms', 'sms-submit': 'login-sms',
      'artist-import-button': 'account-load', 'header-refresh': 'refresh',
      'refresh-auto': 'auto', 'refresh-interval': 'interval',
      'release-kind-filter': 'filter', 'release-unread-filter': 'unread-only'
    };
  const node = (type, key, props, ...children) => ({
    type, key: keyAliases[key] || key, props: props || {},
    children: children.flat(2).filter(x => x !== null && x !== undefined && x !== false)
  });
  const string = x => typeof x === 'string' ? x : '';
  const count = x => Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0;
  const items = x => Array.isArray(x) ? x : [];
  function localAuthMessage(value, fallback) {
    const message=string(value).replace(/[\u0000-\u001f]/g,' ').trim();
    if(!message||/(https?:\/\/|cookie|MUSIC_U|MUSIC_A|__csrf|authorization|bearer|token|password|\d{6,})/i.test(message))return fallback;
    return Array.from(message).slice(0,240).join('');
  }
  const text = (key, value, props) => node('Text', key, Object.assign({
    text: String(value), textColor: 'text', fontSize: 13, minWidth: 0, wrap: true
  }, props));
  const muted = (key, value, props) => text(key, value, Object.assign({
    textColor: 'textMuted', fontSize: 11.5
  }, props));
  const action = (name, ...args) => () => {
    if (typeof A[name] === 'function') return A[name](...args);
  };
  const change = name => value => {
    if (typeof A[name] === 'function') return A[name](value);
  };
  const button = (key, label, fn, disabled, primary) => node(
    primary ? 'PrimaryButton' : 'Button', key, {
      text: label, label, disabled: Boolean(disabled), minHeight: 30,
      onClick: () => { if (!disabled) return fn(); }
    }
  );
  const icon = (key, size, color) => node('Icon', key, {
    svg: NOTE, width: size, height: size, fontSize: size,
    textColor: color || 'accent', shrink: 0
  });
  const badge = (key, value, color) => node('Badge', key, {
    text: value, textColor: color || 'textMuted', background: 'surface',
    fontSize: 10.5, paddingX: 6, paddingY: 3, shrink: 0
  });
  const loading = key => node('Loading', key, {
    variant: 'arc', size: 18, color: 'accent', label: '正在处理', shrink: 0
  });
  const row = (key, ...children) => node('Row', key, {
    gap: 8, alignItems: 'center', fillWidth: true, minWidth: 0
  }, children);
  const card = (key, ...children) => node('Column', key, {
    gap: 10, padding: 12, radius: 10, background: 'surface', fillWidth: true, minWidth: 0
  }, children);
  function dateLabel(ms, withTime) {
    if (!Number.isFinite(ms) || ms <= 0) return withTime ? '尚未同步' : '日期待确认';
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return withTime ? '尚未同步' : '日期待确认';
    const pad = n => String(n).padStart(2, '0');
    const day = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return withTime ? day + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : day;
  }
  function uniqueArtists(input) {
    const seen = new Set();
    return items(input).filter(a => {
      if (!a || typeof a.id !== 'string' || !a.id || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }
  function publicCover(value) {
    try {
      const u = new URL(string(value));
      if (!/^p[1-4]\.music\.126\.net$/.test(u.hostname) || u.username || u.password || u.port) return '';
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      u.protocol = 'https:';
      u.search = '?param=160y160';
      u.hash = '';
      return u.toString();
    } catch (_) { return ''; }
  }
  function artwork(key, pic, size) {
    const src = publicCover(pic);
    return src ? node('Image', key, {
      src, width: size, height: size, radius: 8, fit: 'cover', shrink: 0,
      background: 'surfaceHover', label: '公开封面'
    }) : node('Box', key, {
      width: size, height: size, radius: 8, background: 'surfaceHover',
      alignItems: 'center', justify: 'center', shrink: 0, label: '暂无封面'
    }, icon(key + '-note', Math.round(size / 2), 'textMuted'));
  }
  function emptyState(key, title, detail, label, fn) {
    return node('Column', key, {
      gap: 12, paddingX: 16, paddingY: 30, alignItems: 'center', fillWidth: true
    }, icon(key + '-icon', 32, 'textMuted'),
    text(key + '-title', title, {fontWeight: 600, fontSize: 15, textAlign: 'center'}),
    muted(key + '-detail', detail, {textAlign: 'center', maxLines: 5}),
    label ? button(key + '-action', label, fn, false, true) : null);
  }
  const artists = uniqueArtists(vm.artists);
  const existing = new Set(artists.map(a => a.id));
  const selected = new Set(items(vm.selected).map(String));
  const draft = new Set(items(vm.draft).map(String));
  const query = string(vm.query);
  const needle = query.trim().toLocaleLowerCase();
  const matches = artists.filter(a => !needle || string(a.name).toLocaleLowerCase().includes(needle));
  const visible = matches.slice(0, 200);
  const results = uniqueArtists(vm.searchResults).slice(0, 50);
  const dirty = selected.size !== draft.size || Array.from(draft).some(id => !selected.has(id));
  const tab = vm.tab === 1 || vm.tab === 2 ? vm.tab : 0;
  const unread = count(vm.unread);
  const busy = Boolean(vm.accountBusy || vm.smsBusy);
  const interval = Number.isFinite(vm.interval) && vm.interval >= 60 ? Math.floor(vm.interval) : 60;
  const releaseKeys = new Set();
  const releases = items(vm.releases).filter(r => {
    if (!r || typeof r.key !== 'string' || !r.key || releaseKeys.has(r.key)) return false;
    if (r.kind !== 'song' && r.kind !== 'album') return false;
    releaseKeys.add(r.key);
    return true;
  }).slice().sort((a, b) => count(b.date) - count(a.date));
  const filter = vm.filter === 'song' || vm.filter === 'album' ? vm.filter : 'all';
  const filtered = releases.filter(r => (filter === 'all' || r.kind === filter) && (!vm.unreadOnly || r.unread));
  const shown = filtered.slice(0, 80);
  function releaseCard(r) {
    return card('release:' + r.key,
      row('release-main-' + r.key, artwork('cover-' + r.key, r.pic, 56),
        node('Column', 'release-copy-' + r.key, {gap: 4, grow: 1, minWidth: 0},
          text('release-title-' + r.key, string(r.name) || '未命名发行', {fontSize: 14, fontWeight: 600, maxLines: 2}),
          muted('release-artists-' + r.key, string(r.artists) || '歌手待确认', {singleLine: true, ellipsis: '…'}),
          muted('release-date-' + r.key, dateLabel(r.date, false)))),
      row('release-actions-' + r.key,
        badge('release-kind-' + r.key, r.kind === 'song' ? '单曲' : '专辑'),
        r.unread ? badge('release-unread-' + r.key, '未读', 'accent') : null,
        node('Spacer', 'release-space-' + r.key),
        button('release-open-' + r.key, '在网易云打开', action('openRelease', r.key), false, false)));
  }
  function dynamicsPage() {
    let body;
    if (filtered.length) {
      body = node('Column', 'release-cards', {gap: 10, fillWidth: true},
        filtered.length > shown.length ? muted('release-display-limit', '只显示最新 80 条，可筛选单曲、专辑或未读缩小范围。') : null,
        shown.map(releaseCard));
    } else if (vm.syncing && !releases.length) {
      body = emptyState('release-loading', '正在同步动态', '正在查询已保存歌手的最新单曲与专辑。');
    } else if (!selected.size && !releases.length) {
      body = node('Column', 'release-onboarding', {fillWidth: true, alignItems: 'center'},
        emptyState('release-no-selection', '先选几位喜欢的歌手',
          '无需登录也能手动搜索歌手；登录后还可以导入关注名单。', '选择歌手', action('tab', 1)),
        button('empty-account', '登录并导入关注', action('tab', 2), false, false));
    } else if (vm.issue && !releases.length) {
      body = emptyState('release-error', '暂时无法获取动态',
        '请求未完成，请检查网络或稍后重试。已保存的追踪选择不会丢失。', '重试', action('refresh'));
    } else if (filter !== 'all' || vm.unreadOnly) {
      body = emptyState('release-filter-empty', '当前筛选没有结果',
        '可以切换“全部”或关闭“仅未读”，查看已同步的发行记录。');
    } else {
      body = emptyState('release-empty', '暂无发行动态',
        vm.lastSync ? '本次同步尚未发现发行记录，后续会继续自动检查。' : '已保存追踪歌手，点击刷新获取最新发行。',
        '立即刷新', action('refresh'));
    }
    return node('Column', 'dynamics-page', {grow: 1, minHeight: 0, fillWidth: true, gap: 10, paddingTop: 12},
      row('release-summary',
        text('release-summary-text', selected.size + ' 位歌手 · ' + Math.max(count(vm.total), releases.length) + ' 条发行', {grow: 1}),
        badge('release-unread-count', unread + ' 条未读', unread ? 'accent' : 'textMuted')),
      row('release-filters',
        node('Segmented', 'release-kind-filter', {
          items: [{label: '全部', value: 'all'}, {label: '单曲', value: 'song'}, {label: '专辑', value: 'album'}],
          value: filter, onChange: change('filter'), grow: 1, minWidth: 0
        }),
        node('Toggle', 'release-unread-filter', {
          label: '仅未读', value: Boolean(vm.unreadOnly), onChange: change('unreadOnly'), shrink: 0
        })),
      row('release-read-actions', muted('release-sort', '按发行时间排序', {grow: 1}),
        button('release-read-all', '全部标为已读', action('markAllRead'), !unread, false)),
      vm.issue ? card('sync-issue',
        text('sync-issue-title', '同步未完全成功', {textColor: 'warning', fontWeight: 600}),
        muted('sync-issue-copy', vm.lastSync ? '暂时保留上次同步结果，可稍后重试。' : '尚无成功同步记录，请稍后重试。'),
        button('sync-retry', '重试同步', action('refresh'), Boolean(vm.syncing) || !selected.size, false)) : null,
      node('Scroll', 'dynamics-scroll', {grow: 1, minHeight: 0, fillWidth: true}, body));
  }
  function artistRow(a) {
    const name = string(a.name).replace(/[\r\n]+/g, ' ') || '未命名歌手';
    return row('artist-' + a.id, artwork('artist-art-' + a.id, a.pic, 32),
      node('Checkbox', 'artist-check-' + a.id, {
        label: name, value: draft.has(a.id), grow: 1, minWidth: 0,
        singleLine: true, ellipsis: '…', tooltip: name,
        onChange: checked => { if (typeof A.toggleArtist === 'function') return A.toggleArtist(a.id, checked === true); }
      }), badge('artist-source-' + a.id, a.source === 'followed' ? '关注' : '手动'));
  }
  function resultRow(a) {
    const added = existing.has(a.id);
    return row('result-' + a.id, artwork('result-art-' + a.id, a.pic, 32),
      text('result-name-' + a.id, string(a.name) || '未命名歌手', {grow: 1, maxLines: 2}),
      button('result-add-' + a.id, added ? '已添加' : '添加到名单', action('addArtist', a), added, false));
  }
  function artistsPage() {
    const rows = [];
    rows.push(node('Column', 'artist-import', {gap: 8, paddingBottom: 12},
      muted('artist-explanation', '只改变本机追踪名单，不会关注或取消关注网易云歌手。'),
      row('artist-import-controls',
        button('artist-import-button', vm.followingBusy ? '正在导入…' : '导入关注歌手', action('loadFollowed'),
          !vm.loggedIn || Boolean(vm.followingBusy), false),
        vm.followingBusy ? loading('following-loading') : null,
        !vm.loggedIn ? button('artist-login-button', '登录后导入', action('tab', 2), false, false) : null),
      !vm.loggedIn ? muted('artist-guest-hint', '也可以直接搜索其他歌手，手动添加到名单。') : null));
    if (needle || vm.searchBusy || results.length) {
      rows.push(node('Column', 'artist-search-results', {gap: 10, paddingBottom: 12},
        text('artist-search-heading', '其他歌手搜索', {fontWeight: 600}),
        vm.searchBusy ? row('artist-search-loading', loading('search-loading'), muted('search-status', '正在搜索歌手…')) : null,
        results.map(resultRow),
        !results.length && !vm.searchBusy ? muted('artist-search-instruction', '点击“搜索其他歌手”查询在线结果；没有结果时可换个关键词。') : null));
    }
    rows.push(text('artist-list-heading', '本机名单 · 匹配 ' + matches.length + ' 位', {fontWeight: 600, paddingY: 6}));
    if (matches.length > visible.length) rows.push(muted('artist-display-limit', '当前显示前 200 位，请输入名字缩小范围。全选将选择所有搜索匹配。'));
    if (visible.length) rows.push(...visible.map(artistRow));
    else rows.push(node('Column', 'artist-list-empty', {gap: 8, paddingY: 16},
      text('artist-list-empty-title', artists.length ? '本地名单没有匹配歌手' : '本机名单还是空的', {fontWeight: 600}),
      muted('artist-list-empty-copy', artists.length ? '筛选不会清除已选歌手。可换个关键词或搜索其他歌手。' : '输入歌手名后按“搜索其他歌手”，或登录后导入关注名单。')));
    if (vm.followedMore) rows.push(button('artist-more', vm.followingBusy ? '正在载入…' : '加载更多关注歌手',
      action('loadMore'), !vm.loggedIn || Boolean(vm.followingBusy), false));
    return node('Column', 'artists-page', {grow: 1, minHeight: 0, fillWidth: true, gap: 10, paddingTop: 12},
      node('SearchField', 'artist-query', {
        value: query, placeholder: '筛选本地名单 / 输入其他歌手名', label: '歌手名称',
        onChange: change('query'), fillWidth: true
      }),
      row('artist-search-actions',
        muted('artist-local-filter-hint', '输入仅筛选本地，按按钮才联网', {grow: 1, maxLines: 2}),
        button('artist-search-button', vm.searchBusy ? '正在搜索…' : '搜索其他歌手',
          action('search'), !needle || Boolean(vm.searchBusy), false)),
      row('artist-selection-controls',
        text('artist-selection-count', '已选 ' + draft.size + ' 位', {grow: 1, fontWeight: 600}),
        button('artist-select-visible', '全选搜索匹配', action('selectVisible'), !matches.length, false),
        button('artist-clear-selection', '清空', action('clearSelection'), !draft.size, false)),
      node('List', 'artist-list', {grow: 1, minHeight: 0, fillWidth: true}, rows),
      node('Divider', 'artist-footer-rule'),
      row('artist-save-actions',
        muted('artist-draft-status', dirty ? '有未保存的选择' : '选择已保存', {grow: 1}),
        button('artist-cancel', '取消', action('cancelSelection'), !dirty, false),
        button('artist-save', '保存并刷新', action('saveSelection'), !dirty || Boolean(vm.syncing), true)));
  }
  function qrLogin() {
    const state = string(vm.qrState) || 'idle';
    const active = state === 'waiting' || state === 'confirm';
    const generating = state === 'loading';
    const hasQR = active && /^\s*<svg\b/i.test(string(vm.qrSvg));
    const status = {
      idle: '按下按钮后才生成登录二维码', loading: '正在生成二维码…',
      waiting: '请使用网易云音乐 App 扫码', confirm: '已扫码，请在手机上确认登录',
      expired: '二维码已过期，请重新生成', error: '二维码不可用，请稍后重试'
    }[state] || '按下按钮后才生成登录二维码';
    return node('Column', 'qr-login', {gap: 12, fillWidth: true, alignItems: 'center'},
      node('Box', 'qr-frame', {
        width: 216, height: 216, background: '#ffffff',
        alignItems: 'center', justify: 'center', shrink: 0, label: '扫码登录区域'
      }, hasQR ? node('Image', 'qr-image', {
        svg: string(vm.qrSvg), width: 216, height: 216, fit: 'contain',
        background: '#ffffff', label: '网易云扫码登录二维码'
      }) : generating ? loading('qr-loading') : icon('qr-placeholder', 42, '#666666')),
      text('qr-status', status, {textAlign: 'center', maxLines: 3, textColor: state === 'error' ? 'warning' : 'text'}),
      row('qr-buttons',
        node('Spacer', 'qr-left-space'),
        button('qr-start', active ? '刷新二维码' : '生成二维码', action('startQR'), busy || generating, true),
        button('qr-cancel', '取消', action('cancelQR'), !active && !generating, false),
        node('Spacer', 'qr-right-space')),
      muted('qr-privacy', '二维码只在本机生成和显示。请勿分享截图；关闭登录页会结束本次扫码。', {textAlign: 'center', maxLines: 4}));
  }
  function smsLogin() {
    const formKey = String(count(vm.formKey));
    const wait = count(vm.smsWait);
    return node('Column', 'sms-login-' + formKey, {gap: 12, fillWidth: true},
      node('Field', 'country-field-' + formKey, {label: '国家 / 地区区号', description: '默认 86，可直接修改，不含 +'},
        node('TextInput', 'country-input-' + formKey, {
          value: '86', placeholder: '86', maxLength: 5, disabled: busy,
          label: '国家或地区区号', onChange: change('country'), fillWidth: true
        })),
      node('Field', 'phone-field-' + formKey, {label: '手机号'},
        node('TextInput', 'phone-input-' + formKey, {
          value: '', placeholder: '在本机输入手机号', maxLength: 24, disabled: busy,
          label: '手机号', onChange: change('phone'), fillWidth: true, autoComplete: 'none'
        })),
      node('Field', 'captcha-field-' + formKey, {label: '短信验证码'},
        node('TextInput', 'captcha-input-' + formKey, {
          value: '', placeholder: '请输入短信验证码', password: true, maxLength: 12,
          label: '短信验证码', disabled: busy, onChange: change('captcha'), fillWidth: true, autoComplete: 'none'
        })),
      row('sms-buttons',
        button('sms-send', wait ? wait + ' 秒后重试' : vm.smsBusy ? '处理中…' : '发送验证码',
          action('sendSMS'), busy || wait > 0 || !vm.canSend, false),
        node('Spacer', 'sms-buttons-space'),
        button('sms-submit', busy ? '处理中…' : '登录', action('loginSMS'), busy || !vm.canLogin, true)),
      muted('sms-risk', '短信登录可能触发网易云风控、频次限制或额外验证。仅在点击后发送；若受限，请优先使用扫码或官方客户端完成验证。', {maxLines: 6}),
      muted('sms-privacy', '输入不会回显到看板数据树；仍请勿分享输入界面的截图。', {maxLines: 3}));
  }
  function refreshSettings() {
    const values = [60, 120, 300, 600, 900, 1800, 3600];
    if (!values.includes(interval)) values.push(interval);
    values.sort((a, b) => a - b);
    return card('refresh-settings',
      text('refresh-settings-heading', '自动刷新', {fontWeight: 600, fontSize: 14}),
      row('refresh-setting-switch', text('refresh-setting-label', '定时检查新歌与专辑', {grow: 1}),
        node('Switch', 'refresh-auto', {value: vm.auto !== false, label: '自动刷新', onChange: change('auto')})),
      node('Field', 'refresh-interval-field', {label: '刷新间隔', description: '默认 60 秒；关闭自动刷新后仍可手动刷新。'},
        node('Select', 'refresh-interval', {
          items: values.map(value => ({label: value % 60 === 0 ? (value / 60) + ' 分钟' : value + ' 秒', value})),
          value: interval, disabled: vm.auto === false, fillWidth: true,
          onChange: value => { if (typeof A.interval === 'function' && Number.isFinite(value)) return A.interval(value); }
        })),
      muted('refresh-system-hint', '实际执行时间受网络与系统后台调度影响。', {maxLines: 2}));
  }
  function accountPage() {
    const mode = vm.loginMode === 'sms' ? 'sms' : 'qr';
    const signedIn = card('account-signed-in',
      row('account-identity', icon('account-note', 28),
        node('Column', 'account-identity-copy', {gap: 4, grow: 1, minWidth: 0},
          text('account-nickname', string(vm.nickname) || '网易云账号', {fontWeight: 600, fontSize: 15, maxLines: 2}),
          muted('account-login-status', '已登录 · 可导入关注歌手'))),
      button('account-load', vm.followingBusy ? '正在导入…' : '导入关注歌手', action('loadFollowed'), Boolean(vm.followingBusy) || busy, false),
      button('account-import-link', '管理追踪歌手', action('tab', 1), false, true),
      button('account-logout-prompt', '退出登录', action('logoutPrompt'), busy || Boolean(vm.logoutConfirm), false),
      vm.logoutConfirm ? node('Column', 'logout-confirmation', {gap: 10},
        text('logout-confirmation-copy', '确定退出登录？将清除此看板的登录会话、追踪选择和缓存；不会退出网易云 App。', {maxLines: 3}),
        row('logout-confirmation-buttons',
          button('logout-cancel', '取消', action('logoutCancel'), busy, false),
          button('logout-confirm', '确认退出', action('logout'), busy, false))) : null);
    const signIn = card('account-login',
      text('account-login-heading', '登录网易云音乐', {fontWeight: 600, fontSize: 15}),
      muted('account-login-hint', '登录仅用于同步关注名单；不登录也能手动添加歌手。'),
      node('Segmented', 'login-mode', {
        items: [{label: '扫码登录', value: 'qr'}, {label: '手机短信', value: 'sms'}],
        value: mode, disabled: busy, onChange: change('loginMode'), fillWidth: true
      }),
      mode === 'sms' ? smsLogin() : qrLogin());
    return node('Scroll', 'account-scroll', {grow: 1, minHeight: 0, fillWidth: true},
      node('Column', 'account-page', {gap: 12, paddingTop: 12, paddingBottom: 6, fillWidth: true},
        vm.authError ? card('auth-error',
          text('auth-error-heading', '认证未完成', {textColor: 'warning', fontWeight: 600}),
          muted('auth-error-copy', localAuthMessage(vm.authError, '请检查输入或稍后重试。若遇风控，请在网易云官方客户端完成验证。')),
          vm.authDiagnostic ? muted('auth-error-diagnostic', localAuthMessage(vm.authDiagnostic, '认证阶段信息不可用。')) : null) : null,
        vm.authNotice ? card('auth-notice',
          text('auth-notice-heading', '认证提示', {fontWeight: 600}),
          muted('auth-notice-copy', localAuthMessage(vm.authNotice, '认证状态已更新，请根据当前页面提示继续操作。'))) : null,
        vm.loggedIn ? signedIn : signIn,
        refreshSettings(),
        muted('account-security', '会话由控制器保存在系统安全存储中；请勿把手机号、验证码、Cookie 或二维码发到聊天中。', {maxLines: 4})));
  }
  const progress = string(vm.progress);
  const publicProgress = /^[\u3400-\u9fff0-9\s，。·…:：/（）()％%\-]{1,100}$/.test(progress) && !/\d{6,}/.test(progress) ? progress : '正在同步发行动态…';
  const panel = node('Column', 'netease-root', {
    preferredWidth: 420, preferredHeight: 600, fill: true, minWidth: 0,
    minHeight: 0, safeArea: true, padding: 14, gap: 0, textColor: 'text'
  },
    node('Row', 'app-header', {gap: 10, alignItems: 'center', fillWidth: true, paddingBottom: 12, minWidth: 0},
      icon('app-mark', 25),
      node('Column', 'app-heading-copy', {gap: 3, grow: 1, minWidth: 0},
        text('app-title', '网易云歌手动态', {fontSize: 16, fontWeight: 700, singleLine: true}),
        muted('app-subtitle', vm.loggedIn ? '已登录 · 追踪你喜欢的歌手' : '本机追踪 · 无需登录也可使用', {singleLine: true, ellipsis: '…'})),
      vm.syncing ? loading('header-sync-loading') : null,
      button('header-refresh', '刷新', action('refresh'), Boolean(vm.syncing) || !selected.size, false)),
    node('Tabs', 'app-tabs', {
      labels: ['动态', '歌手', '账号'], value: tab, fillWidth: true,
      onChange: value => { if ((value === 0 || value === 1 || value === 2) && typeof A.tab === 'function') return A.tab(value); }
    }),
    tab === 1 ? artistsPage() : tab === 2 ? accountPage() : dynamicsPage(),
    node('Divider', 'app-footer-rule', {marginTop: 10}),
    node('Column', 'app-footer', {gap: 3, paddingTop: 8, fillWidth: true},
      muted('app-footer-status', vm.syncing ? publicProgress : '上次同步：' + dateLabel(vm.lastSync, true), {singleLine: true, ellipsis: '…'}),
      muted('app-footer-schedule', (vm.auto !== false ? '自动刷新 · ' + interval + ' 秒' : '自动刷新已暂停') + (vm.issue ? ' · 同步需重试' : ''), {singleLine: true, ellipsis: '…'})));
  const tray = {
    title: selected.size ? (vm.syncing && !vm.lastSync ? '…' : (unread > 999 ? '999+' : unread) + ' 新') : '选歌手',
    icon: 'data:image/svg+xml,' + encodeURIComponent(NOTE), iconTemplate: true,
    tooltip: '歌手新歌动态 · 追踪 ' + selected.size + ' 位歌手 · ' + dateLabel(vm.lastSync, true),
    menu: [
      {label: '立即刷新', disabled: Boolean(vm.syncing) || !selected.size, onClick: () => { if (!vm.syncing && selected.size) return action('refresh')(); }},
      {label: '自动刷新', checked: vm.auto !== false, onClick: action('auto', vm.auto === false)},
      {separator: true},
      {label: '最新动态', onClick: action('tab', 0)},
      {label: '管理追踪歌手', onClick: action('tab', 1)},
      {label: '账号与设置', onClick: action('tab', 2)}
    ]
  };
  if (vm.issue) tray.error = '同步未完全成功，请打开看板重试。';
  return {tray, panel};
}
