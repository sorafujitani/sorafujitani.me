import tokens from '@sorafujitani/document-design-system/tokens.css' with { type: 'text' };
import theme from '@sorafujitani/document-design-system/theme.css' with { type: 'text' };
import styles from './readers.css' with { type: 'text' };
import { choices, statuses, type Reader, type Status } from './readers';

const labels = { pending: '申請中', approved: '承認済み', denied: '拒否済み', revoked: '取り消し済み' };
const actions = { approved: '承認する', denied: '拒否する', revoked: '承認を取り消す' };
const dates = new Intl.DateTimeFormat('ja-JP', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tokyo',
});

// Only insert user-supplied text in text nodes.
function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function page(title: string, content: string) {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Private Blog | Sora Fujitani</title>
  <style>${tokens}\n${theme}\n${styles}</style>
</head>
<body class="sora-theme">
  <header>
    <a class="brand" href="/">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
        <rect x="4.5" y="10" width="15" height="11" rx="3"/>
        <path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2"/>
      </svg>Private Blog
    </a>
    <a href="/cdn-cgi/access/logout">ログアウト</a>
  </header>
  <main>
    <h1>${title}</h1>
    ${content}
  </main>
  <footer>Sora Fujitani</footer>
</body>
</html>`;
}

export function notice(message: string, back: string) {
  return page('お知らせ', `<p>${message}</p><a href="${back}">戻る</a>`);
}

export function readerPage(email: string, status: Status | null) {
  const account = `<p class="identity">ログイン中のアカウント<strong>${escapeText(email)}</strong></p>`;
  if (!status) {
    return page('閲覧を申請する', `
      <p>このブログは承認された読者だけが読めます。管理者にメールアドレスとメッセージを送ります。</p>
      ${account}
      <form method="post" action="/request/">
        <label for="message">管理者へのメッセージ <small>任意・200文字まで</small></label>
        <textarea id="message" name="message" maxlength="200" rows="4" placeholder="お名前や、どこで知り合ったかなど"></textarea>
        <button class="primary">閲覧を申請する</button>
      </form>`);
  }
  const [title, message] = {
    pending: ['承認を待っています', '閲覧申請を受け付けました。管理者が確認するまでお待ちください。'],
    approved: ['閲覧が承認されています', 'このアカウントで記事を読めます。'],
    denied: ['申請は承認されませんでした', 'このアカウントでは記事を閲覧できません。'],
    revoked: ['閲覧の承認が取り消されました', 'このアカウントでは現在、記事を閲覧できません。'],
  }[status];
  return page(title, `<p>${message}</p>${account}
    ${status === 'approved' ? '<a class="primary" href="/">記事一覧へ</a>' : '<a href="/">最新の状態を確認する</a>'}`);
}

function row(reader: Reader) {
  const updated = reader.status === 'pending' ? '' : ` ・ 更新 ${dates.format(reader.updated_at * 1000)}`;
  return `<li>
    <h2>${escapeText(reader.email)}</h2>
    <small>申請 ${dates.format(reader.requested_at * 1000)}${updated}</small>
    ${reader.message ? `<p class="message">${escapeText(reader.message)}</p>` : ''}
    <form method="post" action="/admin/" aria-label="閲覧権限の変更">
      <input type="hidden" name="id" value="${reader.id}">
      <input type="hidden" name="revision" value="${reader.revision}">
      <input type="hidden" name="from" value="${reader.status}">
      ${choices(reader.status).map(to => `<button name="to" value="${to}" class="${to === 'approved' ? 'primary' : ''}">${actions[to]}</button>`).join('')}
    </form>
  </li>`;
}

export function adminPage(status: Status, { items, hasMore }: { items: Reader[]; hasMore: boolean }, current: number, result: string | null) {
  const href = '/admin/?status=' + status + '&amp;page=';
  const feedback = result === 'approved' ? '閲覧を承認しました。' :
    result === 'denied' ? '申請を拒否しました。' : result === 'revoked' ? '承認を取り消しました。' : '';
  return page('読者管理', `
    <nav aria-label="申請の状態">${statuses.map(s =>
      `<a href="/admin/?status=${s}" ${status === s ? 'aria-current="page"' : ''}>${labels[s]}</a>`).join('')}
    </nav>
    ${feedback ? `<p role="status">${feedback}</p>` : ''}
    ${items.length ? `<ul>${items.map(row).join('')}</ul>` : `<p class="empty">${labels[status]}の読者はいません。</p>`}
    <div class="pages">
      ${current > 1 ? `<a href="${href}${current - 1}">前のページ</a>` : ''}
      ${hasMore ? `<a href="${href}${current + 1}">次のページ</a>` : ''}
    </div>
    <a href="/">記事一覧へ</a>`);
}
